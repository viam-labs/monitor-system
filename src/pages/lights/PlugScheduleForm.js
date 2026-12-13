import React, { useState } from 'react';
import TimeSelect from '../../components/TimeSelect';
import ScheduleFormShell from '../../components/ScheduleFormShell';

export default function PlugScheduleForm({ initial, busy, submitLabel, onSubmit, onCancel }) {
  const [name, setName] = useState(initial.name || '');
  const [time, setTime] = useState(initial.time || '17:00');
  const [action, setAction] = useState(initial.action || 'on');
  const [days, setDays] = useState(initial.days_of_week || []);

  const submit = (e) => {
    e.preventDefault();
    if (!time) return;
    const payload = {
      name: name.trim() || `Turn ${action}`,
      time,
      action,
      days_of_week: days,
      enabled: initial.enabled !== false,
    };
    if (initial.id) payload.id = initial.id;
    onSubmit(payload);
  };

  return (
    <ScheduleFormShell
      name={name}
      onNameChange={setName}
      days={days}
      onDaysChange={setDays}
      busy={busy}
      submitLabel={submitLabel}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label className="automation-form__field">
        <span className="automation-form__label">Time</span>
        <TimeSelect value={time} onChange={setTime} disabled={busy} />
      </label>
      <label className="automation-form__field">
        <span className="automation-form__label">Turn</span>
        <select
          className="cups-select"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          disabled={busy}
        >
          <option value="on">On</option>
          <option value="off">Off</option>
        </select>
      </label>
    </ScheduleFormShell>
  );
}
