import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface DateTimePickerProps {
  value: string; // YYYY-MM-DDTHH:mm
  onChange: (value: string) => void;
  required?: boolean;
  id?: string;
  compact?: boolean;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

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

function formatDisplay(d: Date, compact?: boolean): string {
  const monthShort = MONTHS[d.getMonth()].slice(0, 3);
  const h24 = d.getHours();
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  if (compact) {
    return `${monthShort} ${d.getDate()}, ${d.getFullYear()}, ${h12}:${pad2(d.getMinutes())} ${ampm}`;
  }
  return `${monthShort} ${d.getDate()}, ${d.getFullYear()} • ${pad2(h12)}:${pad2(d.getMinutes())} ${ampm}`;
}

export default function DateTimePicker({ value, onChange, required, id, compact }: DateTimePickerProps) {
  const selected = useMemo(() => parseLocalValue(value), [value]);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selected.getFullYear());
  const [viewMonth, setViewMonth] = useState(selected.getMonth());
  const [popPos, setPopPos] = useState<{ top: number; left: number; openUp: boolean }>({ top: 0, left: 0, openUp: false });

  const h24 = selected.getHours();
  const isPM = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const minute = selected.getMinutes();

  const [hourDraft, setHourDraft] = useState(pad2(h12));
  const [minDraft, setMinDraft] = useState(pad2(minute));

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setViewYear(selected.getFullYear());
    setViewMonth(selected.getMonth());
    setHourDraft(pad2(h12));
    setMinDraft(pad2(minute));
  }, [selected, h12, minute]);

  const updatePosition = useCallback(() => {
    const trig = triggerRef.current;
    if (!trig) return;
    const rect = trig.getBoundingClientRect();
    const popW = Math.min(448, window.innerWidth - 24);
    const popH = popoverRef.current?.offsetHeight || 390;

    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUp = spaceBelow < popH && spaceAbove > spaceBelow;

    let top = openUp ? rect.top - popH - 8 : rect.bottom + 8;
    top = Math.max(10, Math.min(top, window.innerHeight - popH - 10));

    let left = compact ? rect.right - popW : rect.left;
    left = Math.max(12, Math.min(left, window.innerWidth - popW - 12));

    setPopPos({ top, left, openUp });
  }, [compact]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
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

  function stepHour(delta: number) {
    const next = ((h12 - 1 + delta + 12) % 12) + 1;
    updateTime(next, minute, isPM);
  }

  function stepMinute(delta: number) {
    const next = (minute + delta + 60) % 60;
    updateTime(h12, next, isPM);
  }

  function commitHourDraft(raw: string) {
    const digits = raw.replace(/\D/g, '');
    if (!digits) {
      setHourDraft(pad2(h12));
      return;
    }
    let n = parseInt(digits, 10);
    if (n < 1) n = 1;
    if (n > 12) n = 12;
    setHourDraft(pad2(n));
    updateTime(n, minute, isPM);
  }

  function commitMinDraft(raw: string) {
    const digits = raw.replace(/\D/g, '');
    if (!digits) {
      setMinDraft(pad2(minute));
      return;
    }
    let n = parseInt(digits, 10);
    if (n < 0) n = 0;
    if (n > 59) n = 59;
    setMinDraft(pad2(n));
    updateTime(h12, n, isPM);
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

  const popoverNode = open ? (
    <div
      ref={popoverRef}
      className={`dtp-popover dtp-popover-portal ${popPos.openUp ? 'is-up' : ''}`}
      style={{ top: popPos.top, left: popPos.left }}
      role="dialog"
      aria-label="Choose due date and time"
    >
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

        {/* Stepper + Editable Box Time Panel */}
        <div className="dtp-time">
          <div className="dtp-time-title">TIME</div>
          <div className="dtp-stepper-row">
            {/* Hour */}
            <div className="dtp-step-col">
              <button type="button" className="dtp-step-arrow" onClick={() => stepHour(1)} aria-label="Increase hour">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="18 15 12 9 6 15" /></svg>
              </button>
              <input
                type="text"
                inputMode="numeric"
                maxLength={2}
                className="dtp-step-input"
                value={hourDraft}
                aria-label="Hour"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '').slice(0, 2);
                  setHourDraft(val);
                  const n = parseInt(val, 10);
                  if (n >= 1 && n <= 12) updateTime(n, minute, isPM);
                }}
                onBlur={() => commitHourDraft(hourDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') { e.preventDefault(); stepHour(1); }
                  if (e.key === 'ArrowDown') { e.preventDefault(); stepHour(-1); }
                  if (e.key === 'Enter') { e.preventDefault(); commitHourDraft(hourDraft); }
                }}
              />
              <button type="button" className="dtp-step-arrow" onClick={() => stepHour(-1)} aria-label="Decrease hour">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
              </button>
            </div>

            <div className="dtp-step-colon" aria-hidden="true">
              <span /><span />
            </div>

            {/* Minute */}
            <div className="dtp-step-col">
              <button type="button" className="dtp-step-arrow" onClick={() => stepMinute(1)} aria-label="Increase minute">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="18 15 12 9 6 15" /></svg>
              </button>
              <input
                type="text"
                inputMode="numeric"
                maxLength={2}
                className="dtp-step-input"
                value={minDraft}
                aria-label="Minute"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '').slice(0, 2);
                  setMinDraft(val);
                  const n = parseInt(val, 10);
                  if (!Number.isNaN(n) && n >= 0 && n <= 59) updateTime(h12, n, isPM);
                }}
                onBlur={() => commitMinDraft(minDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') { e.preventDefault(); stepMinute(1); }
                  if (e.key === 'ArrowDown') { e.preventDefault(); stepMinute(-1); }
                  if (e.key === 'Enter') { e.preventDefault(); commitMinDraft(minDraft); }
                }}
              />
              <button type="button" className="dtp-step-arrow" onClick={() => stepMinute(-1)} aria-label="Decrease minute">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
              </button>
            </div>

            {/* AM / PM toggle */}
            <button
              type="button"
              className="dtp-ampm-toggle"
              onClick={() => updateTime(h12, minute, !isPM)}
              title="Click to switch AM / PM"
            >
              {isPM ? 'PM' : 'AM'}
            </button>
          </div>
        </div>
      </div>

      <div className="dtp-footer">
        <button type="button" className="dtp-foot-link" onClick={() => applyPreset('now')}>Now</button>
        <button type="button" className="dtp-done-btn" onClick={() => setOpen(false)}>Done</button>
      </div>
    </div>
  ) : null;

  return (
    <div className={`dtp-root ${compact ? 'is-compact' : ''}`}>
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
        ref={triggerRef}
        id={id}
        type="button"
        className={`dtp-trigger ${compact ? 'is-compact' : ''} ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className="dtp-trigger-text">{value ? formatDisplay(selected, compact) : 'Select date & time'}</span>
        <span className="dtp-trigger-icon" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="3" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </span>
      </button>

      {popoverNode && createPortal(popoverNode, document.body)}
    </div>
  );
}
