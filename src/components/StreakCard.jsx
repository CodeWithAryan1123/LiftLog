import { useMemo } from 'react';
import { calculateWorkoutStreak } from '../utils/streak';
import './StreakCard.css';

export default function StreakCard({ dates }) {
  const streak = useMemo(() => calculateWorkoutStreak(dates || []), [dates]);

  return (
    <div className="streak-card" aria-label="Workout streak">
      <div className="streak-icon" aria-hidden="true">🔥</div>
      <div className="streak-content">
        <div className="streak-label">Current streak</div>
        <div className="streak-value">
          {streak} <span>{streak === 1 ? 'day' : 'days'}</span>
        </div>
        <div className="streak-hint">Sundays don't break your streak</div>
      </div>
    </div>
  );
}
