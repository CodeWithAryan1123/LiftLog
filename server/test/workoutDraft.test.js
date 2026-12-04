import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDraft } from '../routes/workouts.js';

test('accepts a bounded unfinished workout draft', () => {
  assert.equal(validateDraft({
    weight: '80',
    reps: '8',
    isDropSet: false,
    dropStages: [{ weight: '', reps: '' }],
  }), null);
});

test('rejects malformed or oversized workout drafts', () => {
  assert.match(validateDraft({ weight: 80 }), /weight must be a string/);
  assert.match(validateDraft({ isDropSet: 'false' }), /set type is invalid/);
  assert.match(validateDraft({
    dropStages: Array.from({ length: 13 }, () => ({ weight: '', reps: '' })),
  }), /drop stages are invalid/);
});
