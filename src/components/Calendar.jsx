import { useState, useMemo } from 'react';
import './Calendar.css';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function Calendar({
  selectedDate,
  onSelectDate,
  dates,
}) {
  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const workoutDates = useMemo(() => new Set(dates), [dates]);

  const firstDay = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const cells = [];
  for (let i = 0; i < firstDay; i++) {
    cells.push(<div key={`empty-${i}`} className="cal-cell cal-empty" />);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const isSelected = dateStr === selectedDate;
    const isToday = dateStr === todayStr;
    const hasWorkout = workoutDates.has(dateStr);

    cells.push(
      <button
        key={dateStr}
        type="button"
        className={`cal-cell ${isSelected ? 'cal-selected' : ''} ${isToday ? 'cal-today' : ''}`}
        onClick={() => onSelectDate(dateStr)}
        aria-label={`${dateStr}${hasWorkout ? ', workout logged' : ''}`}
        aria-pressed={isSelected}
      >
        <span className="cal-day-num">{d}</span>
        {hasWorkout && <span className="cal-dot" />}
      </button>
    );
  }

  function prevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(viewYear - 1);
    } else {
      setViewMonth(viewMonth - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(viewYear + 1);
    } else {
      setViewMonth(viewMonth + 1);
    }
  }

  return (
    <div className="calendar">
      <div className="cal-header">
        <button className="cal-nav" onClick={prevMonth} aria-label="Previous month">‹</button>
        <h2 className="cal-title">{MONTHS[viewMonth]} {viewYear}</h2>
        <button className="cal-nav" onClick={nextMonth} aria-label="Next month">›</button>
      </div>
      <div className="cal-weekdays">
        {DAYS.map((d) => (
          <div key={d} className="cal-weekday">{d}</div>
        ))}
      </div>
      <div className="cal-grid">{cells}</div>
    </div>
  );
}
