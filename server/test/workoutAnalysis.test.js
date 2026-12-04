import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analysisInput,
  generateWorkoutAnalysis,
  hasSufficientHistory,
  parseAnalysis,
} from '../services/workoutAnalysis.js';

const context = {
  history: { totalWorkoutDays: 2, firstWorkoutDate: '2026-01-01', latestWorkoutDate: '2026-01-08' },
  analytics: { allTime: { summary: { sets: 3, reps: 20, volume: 1000 } }, muscleGroups: [] },
  exerciseProgression: [],
  profile: { primaryGoal: 'strength', experienceLevel: 'beginner' },
  generatedAt: 'should-not-be-sent',
};

test('only sends workout metrics and relevant profile fields to the provider', () => {
  const input = analysisInput(context);
  assert.equal(input.generatedAt, undefined);
  assert.deepEqual(input.profile, context.profile);
});

test('requires recorded workout history', () => {
  assert.equal(hasSufficientHistory({ history: { totalWorkoutDays: 0 } }), false);
  assert.equal(hasSufficientHistory(context), true);
});

test('rejects malformed provider output', () => {
  assert.throws(() => parseAnalysis('{}'), /incomplete response/);
});

test('sends authenticated provider request and parses grounded report', async () => {
  let request;
  const report = {
    summary: 'Two recorded training days are available.',
    strengthProgression: 'Bench press is the only tracked exercise.',
    consistency: 'Training occurred on two dates.',
    muscleGroups: 'Chest is the only recorded muscle group.',
    suggestions: ['Log more sessions before drawing strong conclusions.', 'Keep recording comparable sets.'],
  };
  const result = await generateWorkoutAnalysis(context, {
    env: { OPENAI_API_KEY: 'test-key', OPENAI_MODEL: 'test-model' },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(report) } }] }) };
    },
  });

  assert.deepEqual(result, report);
  assert.equal(request.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(request.options.headers.Authorization, 'Bearer test-key');
  assert.equal(JSON.parse(request.options.body).max_tokens, 500);
  const requestBody = JSON.parse(request.options.body);
  assert.equal(JSON.parse(requestBody.messages[1].content).history.totalWorkoutDays, 2);
  assert.doesNotMatch(requestBody.messages[1].content, /should-not-be-sent/);
});

test('aborts a stalled analysis provider request', async () => {
  await assert.rejects(
    () => generateWorkoutAnalysis(context, {
      env: { OPENAI_API_KEY: 'test-key' },
      timeoutMs: 5,
      fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
    }),
    (error) => error.code === 'AI_PROVIDER_ERROR' && /took too long/.test(error.message)
  );
});

test('does not fabricate a result when credentials are missing', async () => {
  await assert.rejects(
    () => generateWorkoutAnalysis(context, { env: {} }),
    (error) => error.code === 'AI_NOT_CONFIGURED'
  );
});
