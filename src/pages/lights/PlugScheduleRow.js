import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { summarizeDays } from '../../components/DayPicker';
import { formatClock } from './helpers';
import PlugScheduleForm from './PlugScheduleForm';

export default function PlugScheduleRow({ schedule, busy, onSave, onDelete, onToggleEnabled }) {
  const [expanded, setExpanded] = useState(false);
  const enabled = schedule.enabled !== false;
  const days = summarizeDays(schedule.days_of_week);
  const sub = [formatClock(schedule.time), days || 'every day', `turn ${schedule.action}`]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="lights-ivw">
      <div className="lights-inv">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="lights-inv__btn"
        >
          <div className="lights-inv__tx">
            <div className={'lights-inv__nm' + (enabled ? '' : ' lights-inv__nm--dim')}>
              {schedule.name || 'Schedule'}
            </div>
            <div className="lights-inv__sb">{sub}{enabled ? '' : ' · paused'}</div>
          </div>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={busy}
          className={'lights-sw' + (enabled ? '' : ' lights-sw--off')}
          onClick={(e) => { e.stopPropagation(); onToggleEnabled(schedule.id, !enabled); }}
          aria-label={`Enable ${schedule.name || 'schedule'}`}
        />
        <ChevronRight
          className={'lights-inv__chev' + (expanded ? ' lights-inv__chev--open' : '')}
          size={15}
          strokeWidth={2}
          onClick={() => setExpanded((v) => !v)}
        />
      </div>
      {expanded && (
        <div className="lights-xp">
          <PlugScheduleForm
            initial={schedule}
            busy={busy}
            submitLabel="Save"
            onSubmit={onSave}
          />
          <div className="lights-xp__footer">
            <button
              type="button"
              className="lights-row__act--danger"
              onClick={() => onDelete(schedule.id)}
              disabled={busy}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
