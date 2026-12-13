const FRACTION_LABELS = {
  0: '0',
  0.125: '⅛',
  0.25: '¼',
  0.375: '⅜',
  0.5: '½',
  0.625: '⅝',
  0.75: '¾',
  0.875: '⅞',
};

export function labelForCups(cups) {
  if (cups == null || Number.isNaN(cups)) return '';
  const whole = Math.floor(cups);
  const frac = Number((cups - whole).toFixed(3));
  const fracLabel = FRACTION_LABELS[frac];
  if (whole === 0) {
    if (fracLabel === undefined) return `${cups} cups`;
    return `${fracLabel} cup`;
  }
  if (frac === 0) return `${whole} cup${whole === 1 ? '' : 's'}`;
  if (fracLabel === undefined) return `${cups} cups`;
  return `${whole}${fracLabel} cups`;
}

// PetSafe dispenses in ⅛-cup increments.
export const FEED_STEP_CUPS = 0.125;
export const FEED_MIN_CUPS = 0.125;
export const FEED_MAX_CUPS = 4;
export const FEED_FALLBACK_CUPS = 1;

export const FEED_CONFIRM = {
  title: 'Feed Zion',
  hint: 'Dispensed over about 7 minutes.',
  confirmLabel: 'Feed',
};

export const CUP_OPTIONS = Array.from(
  { length: Math.round(FEED_MAX_CUPS / FEED_STEP_CUPS) },
  (_, i) => (i + 1) * FEED_STEP_CUPS,
);

export function gramsForCups(cups, gramsPerCup) {
  if (typeof cups !== 'number' || typeof gramsPerCup !== 'number' || gramsPerCup <= 0) {
    return null;
  }
  return Math.round(cups * gramsPerCup);
}

export function labelForCupsWithGrams(cups, gramsPerCup) {
  const label = labelForCups(cups);
  const grams = gramsForCups(cups, gramsPerCup);
  return grams == null ? label : `${label} · ≈${grams} g`;
}

export function feedAmount(defaultCups, gramsPerCup) {
  return {
    value: defaultCups ?? FEED_FALLBACK_CUPS,
    unit: 'cups',
    step: FEED_STEP_CUPS,
    min: FEED_MIN_CUPS,
    max: FEED_MAX_CUPS,
    snapToStep: true,
    detail: (cups) => {
      const grams = gramsForCups(cups, gramsPerCup);
      return grams == null ? null : `≈${grams} g`;
    },
  };
}

export function formatScheduleTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatVacationUntil(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

// PetSafe returns naive timestamps that are UTC. Date.parse of naive
// strings is browser-dependent, so append Z to force UTC.
export function parseServerTimestamp(raw) {
  if (raw == null) return NaN;
  if (typeof raw === 'number') {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw !== 'string') return NaN;
  const hasTz = /[Zz]|[+-]\d{2}:?\d{2}$/.test(raw);
  return Date.parse(hasTz ? raw : raw + 'Z');
}

export function extractLastFedTimestamp(lastFeeding, localLastFedAt) {
  const candidates = [];
  if (localLastFedAt) candidates.push(localLastFedAt);
  if (lastFeeding) {
    for (const key of ['created_at', 'timestamp', 'time', 'date']) {
      const ms = parseServerTimestamp(lastFeeding[key]);
      if (!Number.isNaN(ms)) candidates.push(ms);
    }
  }
  // Skip future timestamps — better to show nothing than "just now" for 3:51 PM at 1:24 PM.
  const nowMs = Date.now();
  const valid = candidates.filter(ms => ms <= nowMs + 60000);
  return valid.length ? Math.max(...valid) : null;
}

export function nowLocalDatetimeInput() {
  const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}
