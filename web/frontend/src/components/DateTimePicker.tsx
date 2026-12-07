import { useEffect, useMemo, useRef, useState } from 'react';

interface DateTimePickerProps {
  value: string; // YYYY-MM-DDTHH:mm
  onChange: (value: string) => void;
  required?: boolean;
  id?: string;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1); // 1..12
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => i);    // 0..59

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseLocalValue(val: string): Date {
  if (val) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(val);
    if (m) {
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
      if (!Number.isNaN(d.getTime())) return d;
    }
    const fallback = new Date(val);
    if (!Number.isNaN(fallback.getTime())) return fallback;
  }
  return new Date();
}

function formatLocalValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDisplay(d: Date): string {
  const monthShort = MONTHS[d.getMonth()].slice(0, 3);
  const h24 = d.getHours();
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${monthShort} ${d.getDate()}, ${d.getFullYear()} • ${pad2(h12)}:${pad2(d.getMinutes())} ${ampm}`;
}

export default function DateTimePicker({ value, onChange, required, id }: DateTimePickerProps) {
  const selected = useMemo(() => parseLocalValue(value), [value]);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selected.getFullYear());
  const [viewMonth, setViewMonth] = useState(selected.getMonth());

  const rootRef = useRef<HTMLDivElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setViewYear(selected.getFullYear());
    setViewMonth(selected.getMonth());
  }, [selected]);

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Center active hour & minute when opening
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      hourListRef.current?.querySelector('.is-selected')?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      minListRef.current?.querySelector('.is-selected')?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

    const cells: { date: Date; inMonth: boolean }[] = [];
    for (let i = startWeekday - 1; i >= 0; i--) {
      cells.push({ date: new Date(viewYear, viewMonth - 1, prevMonthDays - i), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push({ date: new Date(viewYear, viewMonth, day), inMonth: true });
    }
    const remaining = 42 - cells.length;
    for (let day = 1; day <= remaining; day++) {
      cells.push({ date: new Date(viewYear, viewMonth + 1, day), inMonth: false });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const today = new Date();
  const h24 = selected.getHours();
  const isPM = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const minute = selected.getMinutes();

  function updateDate(year: number, month: number, day: number) {
    const next = new Date(selected);
    next.setFullYear(year, month, day);
    onChange(formatLocalValue(next));
  }

  function updateTime(nextH12: number, nextMin: number, nextIsPM: boolean) {
    const next = new Date(selected);
    let nextH24 = nextH12 % 12;
    if (nextIsPM) nextH24 += 12;
    next.setHours(nextH24, nextMin, 0, 0);
    onChange(formatLocalValue(next));
  }

  function applyPreset(kind: 'plus2h' | 'plus4h' | 'today6pm' | 'tomorrow9am' | 'now') {
    const d = new Date();
    if (kind === 'plus2h') d.setHours(d.getHours() + 2);
    else if (kind === 'plus4h') d.setHours(d.getHours() + 4);
    else if (kind === 'today6pm') d.setHours(18, 0, 0, 0);
    else if (kind === 'tomorrow9am') {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
    }
    onChange(formatLocalValue(d));
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  }

  function shiftMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  function isSameDay(a: Date, b: Date): boolean {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  return (
    <div className="dtp-root" ref={rootRef}>
      {required && (
        <input
          type="text"
          value={value}
          required
          readOnly
          tabIndex={-1}
          aria-hidden="true"
          className="dtp-hidden-input"
        />
      )}
      <button
        id={id}
        type="button"
        className={`dtp-trigger ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className="dtp-trigger-text">{value ? formatDisplay(selected) : 'Select date & time'}</span>
        <span className="dtp-trigger-icon" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="3" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </span>
      </button>

      {open && (
        <div className="dtp-popover" role="dialog" aria-label="Choose due date and time">
          {/* Quick Presets */}
          <div className="dtp-presets">
            <button type="button" className="dtp-preset-pill" onClick={() => applyPreset('plus2h')}>+2 Hours</button>
            <button type="button" className="dtp-preset-pill" onClick={() => applyPreset('plus4h')}>+4 Hours</button>
            <button type="button" className="dtp-preset-pill" onClick={() => applyPreset('today6pm')}>Today 6 PM</button>
            <button type="button" className="dtp-preset-pill" onClick={() => applyPreset('tomorrow9am')}>Tomorrow 9 AM</button>
          </div>

          <div className="dtp-body">
            {/* Calendar Panel */}
            <div className="dtp-cal">
              <div className="dtp-cal-head">
                <div className="dtp-month-label">
                  {MONTHS[viewMonth]} <span>{viewYear}</span>
                </div>
                <div className="dtp-nav-btns">
                  <button type="button" className="dtp-nav-btn" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
                  </button>
                  <button type="button" className="dtp-nav-btn" onClick={() => shiftMonth(1)} aria-label="Next month">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
                  </button>
                </div>
              </div>

              <div className="dtp-weekdays">
                {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
              </div>

              <div className="dtp-days">
                {calendarCells.map(({ date, inMonth }) => {
                  const isSel = isSameDay(date, selected);
                  const isToday = isSameDay(date, today);
                  return (
                    <button
                      key={date.toISOString()}
                      type="button"
                      className={`dtp-day ${inMonth ? '' : 'is-out'} ${isSel ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`}
                      onClick={() => updateDate(date.getFullYear(), date.getMonth(), date.getDate())}
                    >
                      {date.getDate()}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Time Panel */}
            <div className="dtp-time">
              <div className="dtp-time-badge">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                </svg>
                <span>{pad2(h12)}:{pad2(minute)} {isPM ? 'PM' : 'AM'}</span>
              </div>

              <div className="dtp-time-cols">
                <div className="dtp-time-col" ref={hourListRef} aria-label="Hour">
                  {HOURS_12.map((hr) => (
                    <button
                      key={hr}
                      type="button"
                      className={`dtp-time-cell ${hr === h12 ? 'is-selected' : ''}`}
                      onClick={() => updateTime(hr, minute, isPM)}
                    >
                      {pad2(hr)}
                    </button>
                  ))}
                </div>

                <div className="dtp-time-col" ref={minListRef} aria-label="Minute">
                  {MINUTES_60.map((mn) => (
                    <button
                      key={mn}
                      type="button"
                      className={`dtp-time-cell ${mn === minute ? 'is-selected' : ''}`}
                      onClick={() => updateTime(h12, mn, isPM)}
                    >
                      {pad2(mn)}
                    </button>
                  ))}
                </div>

                <div className="dtp-ampm-col" aria-label="AM or PM">
                  <button
                    type="button"
                    className={`dtp-ampm-btn ${!isPM ? 'is-selected' : ''}`}
                    onClick={() => updateTime(h12, minute, false)}
                  >
                    AM
                  </button>
                  <button
                    type="button"
                    className={`dtp-ampm-btn ${isPM ? 'is-selected' : ''}`}
                    onClick={() => updateTime(h12, minute, true)}
                  >
                    PM
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="dtp-footer">
            <button type="button" className="dtp-foot-link" onClick={() => applyPreset('now')}>Now</button>
            <button type="button" className="dtp-done-btn" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
