function formatDate(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function previousTrainingDate(date) {
  const previous = new Date(date);
  previous.setDate(previous.getDate() - 1);
  if (previous.getDay() === 0) {
    previous.setDate(previous.getDate() - 1);
  }
  return previous;
}

/**
 * Count consecutive workout days, treating Sundays as non-streak days.
 * A streak remains active through Sunday, but a missed Saturday or Monday
 * still breaks it.
 */
export function calculateWorkoutStreak(workoutDates, today = new Date()) {
  const dates = new Set(workoutDates);
  let date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (date.getDay() === 0 || !dates.has(formatDate(date))) {
    date = previousTrainingDate(date);
  }

  let streak = 0;
  while (dates.has(formatDate(date))) {
    streak += 1;
    date = previousTrainingDate(date);
  }
  return streak;
}
