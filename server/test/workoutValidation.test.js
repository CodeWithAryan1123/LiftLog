import test from 'node:test';
import assert from 'node:assert/strict';
import { validateExercises, validateDraft } from '../routes/workouts.js';

const entry = (set) => [{ exercise: 'Squat', bodyPart: 'Legs', sets: [set] }];

test('accepts zero external weight and whole repetitions', () => {
  assert.equal(validateExercises(entry({ weight: 0, reps: 8 })), null);
  assert.equal(validateExercises(entry({
    weight: 40, reps: 10,
    drops: [{ weight: 40, reps: 6 }, { weight: 30, reps: 4 }],
  })), null);
});

test('rejects blank and oversized workout values', () => {
  assert.match(validateExercises(entry({ weight: '', reps: 8 })), /weight/);
  assert.match(validateExercises(entry({ weight: null, reps: 8 })), /weight/);
  assert.match(validateExercises(entry({ weight: 50, reps: 2.5 })), /whole/);
  assert.match(validateExercises(entry({ weight: 50, reps: 10001 })), /whole/);
  assert.match(validateExercises(entry({ weight: 50, reps: 8, drops: Array(13).fill({ weight: 40, reps: 1 }) })), /Drop stages/);
  assert.match(validateExercises([{ exercise: 'X'.repeat(256), sets: [{ weight: 1, reps: 1 }] }]), /name/);
});

test('bounds unfinished input fields', () => {
  assert.equal(validateDraft({ inlineDropWeight: '20', inlineDropReps: '4' }), null);
  assert.match(validateDraft({ inlineDropWeight: '1'.repeat(65) }), /inlineDropWeight/);
  assert.match(validateDraft({ dropStages: [{ weight: '1'.repeat(65) }] }), /drop stages/i);
});
