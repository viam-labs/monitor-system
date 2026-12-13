import { useState, useEffect } from 'react';
import {
  createRobotClient,
  GenericComponentClient,
  SensorClient,
  SwitchClient,
} from '@viamrobotics/sdk';
import Cookies from 'js-cookie';
import { reportRpcError } from '../lib/connectionHealth';

async function createClient() {
  const cookieKey = window.location.pathname.split('/')[2];
  const { apiKey: { id, key }, hostname } = JSON.parse(Cookies.get(cookieKey));
  return await createRobotClient({
    host: hostname,
    signalingAddress: 'https://app.viam.com:443',
    credentials: { type: 'api-key', payload: key, authEntity: id },
  });
}

const PROBE_TIMEOUT_MS = 5000;
const RETRY_INTERVAL_MS = 15000;
// ~1 minute total before we stop retrying a permanently-broken component.
const MAX_RETRY_ROUNDS = 4;

class ProbeTimeout extends Error {
  constructor(name) {
    super(`probe timed out: ${name}`);
    this.isTimeout = true;
  }
}

function probeWithTimeout(fn, name, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ProbeTimeout(name)), ms);
  });
  return Promise.race([fn(), timeout]).finally(() => clearTimeout(timer));
}

function matchGeneric(name, status, into) {
  if (!status || typeof status !== 'object') return;
  if (status.kind === 'clicker') {
    into.doorUnlockName = name;
    return;
  }
  if (status.kind === 'waterer_pump') {
    into.watererName = name;
    return;
  }
  if (status.kind === 'inventory_tracker') {
    const stateSensorName = typeof status.state_sensor === 'string' && status.state_sensor
      ? status.state_sensor
      : null;
    const devices = Array.isArray(status.devices)
      ? status.devices.filter((d) => d && typeof d.name === 'string')
      : [];
    if (!into.inventoryTrackers) into.inventoryTrackers = [];
    into.inventoryTrackers.push({ name, stateSensorName, devices });
    if (!into.inventoryName) {
      into.inventoryName = name;
      if (stateSensorName) into.inventoryStateSensorName = stateSensorName;
    }
    return;
  }
  if (status.kind === 'spotify_controller') {
    into.musicName = name;
    return;
  }
  if (status.kind === 'light') {
    if (!into.lightNames) into.lightNames = [];
    into.lightNames.push(name);
    return;
  }
  if ('food_state' in status || 'food_low_status' in status) {
    into.feederName = name;
  } else if ('on_temp_c' in status || 'off_temp_c' in status || 'bot_position' in status) {
    into.thermostatName = name;
    if (typeof status.bot_name === 'string' && status.bot_name) {
      into.acBotName = status.bot_name;
    }
    if (typeof status.meter_name === 'string' && status.meter_name) {
      into.roomMeterName = status.meter_name;
    }
  } else if ('slide_position' in status) {
    into.curtainName = name;
  }
}

// viam:zigbee2mqtt:switch plugs drive lights (e.g. the Christmas tree), so
// they join lightNames; plugNames tells useLights to talk to them as switches.
function matchSwitch(name, status, into) {
  if (status?.kind !== 'switch') return;
  if (!into.lightNames) into.lightNames = [];
  into.lightNames.push(name);
  if (!into.plugNames) into.plugNames = [];
  into.plugNames.push(name);
}

function matchSensor(name, readings, into) {
  if (!readings || typeof readings !== 'object') return;
  if ('co2_ppm' in readings) {
    into.airName = name;
  } else if ('temperature_c' in readings) {
    into.roomMeterName = name;
  } else if (readings.kind === 'bark_detector') {
    into.barkName = name;
  }
}

async function probeGeneric(c, name, timeoutMs) {
  return probeWithTimeout(
    () => new GenericComponentClient(c, name).doCommand({ command: 'status' }),
    name,
    timeoutMs,
  );
}

async function probeSwitch(c, name, timeoutMs) {
  return probeWithTimeout(
    () => new SwitchClient(c, name).doCommand({ command: 'status' }),
    name,
    timeoutMs,
  );
}

async function probeSensor(c, name, timeoutMs) {
  return probeWithTimeout(
    () => new SensorClient(c, name).getReadings(),
    name,
    timeoutMs,
  );
}

// SDK's resourceNames() gives name+subtype but not model, so we detect
// by capability. Slow probes get retried in the background so a healthy
// component isn't permanently hidden by a laggy first response.
async function detectFeaturePages(c, resources, timeoutMs = PROBE_TIMEOUT_MS) {
  const detected = {
    feederName: null,
    thermostatName: null,
    curtainName: null,
    doorUnlockName: null,
    watererName: null,
    inventoryTrackers: [],
    inventoryName: null,
    inventoryStateSensorName: null,
    acBotName: null,
    roomMeterName: null,
    barkName: null,
    airName: null,
    musicName: null,
    lightNames: [],
    plugNames: [],
  };
  const pendingRetry = [];

  const generics = resources.filter(r => r.subtype === 'generic');
  const sensors = resources.filter(r => r.subtype === 'sensor');
  const switches = resources.filter(r => r.subtype === 'switch');

  // Switches from other modules reject the unknown `status` command; that's fine.
  // Started first so they overlap the generic/sensor probes instead of adding a
  // round trip; they only touch lightNames/plugNames, so ordering doesn't matter.
  const switchProbes = Promise.all(switches.map(async r => {
    try {
      const status = await probeSwitch(c, r.name, timeoutMs);
      matchSwitch(r.name, status, detected);
    } catch (e) {
      if (e?.isTimeout) pendingRetry.push({ kind: 'switch', name: r.name });
    }
  }));

  await Promise.all(generics.map(async r => {
    try {
      const status = await probeGeneric(c, r.name, timeoutMs);
      matchGeneric(r.name, status, detected);
    } catch (e) {
      if (e?.isTimeout) pendingRetry.push({ kind: 'generic', name: r.name });
    }
  }));

  await Promise.all(sensors.map(async r => {
    try {
      const readings = await probeSensor(c, r.name, timeoutMs);
      matchSensor(r.name, readings, detected);
    } catch (e) {
      if (e?.isTimeout) pendingRetry.push({ kind: 'sensor', name: r.name });
    }
  }));

  await switchProbes;

  // Older thermostat versions don't expose bot_name; fall back only when unambiguous.
  if (!detected.acBotName && switches.length === 1) {
    detected.acBotName = switches[0].name;
  }

  return { detected, pendingRetry };
}

function mergeNames(prev, add) {
  const seen = new Set(prev);
  const merged = [...prev];
  for (const n of add) {
    if (n && !seen.has(n)) {
      merged.push(n);
      seen.add(n);
    }
  }
  return merged;
}

function countPending(list) {
  const out = { generic: 0, sensor: 0, switch: 0 };
  for (const r of list) out[r.kind] = (out[r.kind] || 0) + 1;
  return out;
}

function scheduleRetries(c, initialPending, applyDetected, onPendingChange, isCancelled) {
  let remaining = [...initialPending];
  let round = 0;
  let timer = null;

  const tick = async () => {
    if (isCancelled()) return;
    round += 1;
    const stillPending = [];
    for (const entry of remaining) {
      if (isCancelled()) return;
      try {
        const partial = {};
        if (entry.kind === 'generic') {
          const status = await probeGeneric(c, entry.name, PROBE_TIMEOUT_MS);
          matchGeneric(entry.name, status, partial);
        } else if (entry.kind === 'sensor') {
          const readings = await probeSensor(c, entry.name, PROBE_TIMEOUT_MS);
          matchSensor(entry.name, readings, partial);
        } else if (entry.kind === 'switch') {
          const status = await probeSwitch(c, entry.name, PROBE_TIMEOUT_MS);
          matchSwitch(entry.name, status, partial);
        }
        if (!isCancelled()) applyDetected(partial);
      } catch (e) {
        if (e?.isTimeout && round < MAX_RETRY_ROUNDS) stillPending.push(entry);
      }
    }
    remaining = stillPending;
    if (!isCancelled()) onPendingChange(countPending(remaining));
    if (remaining.length > 0 && !isCancelled()) {
      timer = setTimeout(tick, RETRY_INTERVAL_MS);
    }
  };

  timer = setTimeout(tick, RETRY_INTERVAL_MS);
  return () => {
    if (timer) clearTimeout(timer);
  };
}

export function useMachineConnection() {
  const [client, setClient] = useState(null);
  const [cameras, setCameras] = useState([]);
  const [audioName, setAudioName] = useState('');
  const [feederName, setFeederName] = useState(null);
  const [thermostatName, setThermostatName] = useState(null);
  const [curtainName, setCurtainName] = useState(null);
  const [doorUnlockName, setDoorUnlockName] = useState(null);
  const [watererName, setWatererName] = useState(null);
  const [inventoryName, setInventoryName] = useState(null);
  const [inventoryStateSensorName, setInventoryStateSensorName] = useState(null);
  const [inventoryTrackers, setInventoryTrackers] = useState([]);
  const [acBotName, setAcBotName] = useState(null);
  const [roomMeterName, setRoomMeterName] = useState(null);
  const [barkName, setBarkName] = useState(null);
  const [airName, setAirName] = useState(null);
  const [musicName, setMusicName] = useState(null);
  const [lightNames, setLightNames] = useState([]);
  const [plugNames, setPlugNames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detectingFeatures, setDetectingFeatures] = useState(true);
  const [pendingProbes, setPendingProbes] = useState({ generic: 0, sensor: 0, switch: 0 });
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let stopRetries = null;

    const applyDetected = (d) => {
      if (d.feederName) setFeederName(d.feederName);
      if (d.thermostatName) setThermostatName(d.thermostatName);
      if (d.curtainName) setCurtainName(d.curtainName);
      if (d.doorUnlockName) setDoorUnlockName(d.doorUnlockName);
      if (d.watererName) setWatererName(d.watererName);
      if (d.inventoryName) setInventoryName(d.inventoryName);
      if (d.inventoryStateSensorName) setInventoryStateSensorName(d.inventoryStateSensorName);
      if (Array.isArray(d.inventoryTrackers) && d.inventoryTrackers.length > 0) {
        setInventoryTrackers((prev) => {
          const seen = new Set(prev.map((t) => t.name));
          const merged = [...prev];
          for (const t of d.inventoryTrackers) {
            if (t?.name && !seen.has(t.name)) {
              merged.push(t);
              seen.add(t.name);
            }
          }
          return merged;
        });
      }
      if (d.acBotName) setAcBotName(d.acBotName);
      if (d.roomMeterName) setRoomMeterName(d.roomMeterName);
      if (d.barkName) setBarkName(d.barkName);
      if (d.airName) setAirName(d.airName);
      if (d.musicName) setMusicName(d.musicName);
      if (Array.isArray(d.lightNames) && d.lightNames.length > 0) {
        setLightNames((prev) => mergeNames(prev, d.lightNames));
      }
      if (Array.isArray(d.plugNames) && d.plugNames.length > 0) {
        setPlugNames((prev) => mergeNames(prev, d.plugNames));
      }
    };

    async function init() {
      try {
        const c = await createClient();
        if (cancelled) return;
        // WebRTC data channel isn't ready when createRobotClient returns
        // on slower networks; use resourceNames as a readiness probe.
        const resources = await c.resourceNames();
        if (cancelled) return;
        setClient(c);

        const cams = resources
          .filter(r => r.subtype === 'camera')
          .map(r => ({ id: r.name, name: r.name }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setCameras(cams);

        const audio = resources.find(
          r => r.subtype === 'audio_in' || r.subtype === 'audio_input'
        );
        if (audio) setAudioName(audio.name);

        detectFeaturePages(c, resources).then(({ detected, pendingRetry }) => {
          if (cancelled) return;
          applyDetected(detected);
          setPendingProbes(countPending(pendingRetry));
          setDetectingFeatures(false);
          if (pendingRetry.length > 0) {
            stopRetries = scheduleRetries(
              c,
              pendingRetry,
              applyDetected,
              setPendingProbes,
              () => cancelled,
            );
          }
        }).catch(() => {
          if (cancelled) return;
          setDetectingFeatures(false);
        });

        setLoading(false);
      } catch (e) {
        if (cancelled) return;
        setError(e.message);
        setLoading(false);
        reportRpcError({ message: 'not connected: ' + (e.message || '') });
      }
    }

    init();

    return () => {
      cancelled = true;
      if (stopRetries) stopRetries();
    };
  }, []);

  return {
    client,
    cameras,
    audioName,
    feederName,
    thermostatName,
    curtainName,
    doorUnlockName,
    watererName,
    inventoryName,
    inventoryStateSensorName,
    inventoryTrackers,
    acBotName,
    roomMeterName,
    barkName,
    airName,
    musicName,
    lightNames,
    plugNames,
    loading,
    detectingFeatures,
    pendingProbes,
    error,
  };
}
