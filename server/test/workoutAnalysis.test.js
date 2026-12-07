import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analysisInput,
  generateWorkoutAnalysis,
  hasSufficientHistory,
  isAnalysisConfigured,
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

test('bounds AI context and excludes raw workout entries', () => {
  const many = {
    ...context,
    history: {
      ...context.history,
      recentWorkouts: [{ date: '2026-01-08', exercises: [{ exercise: 'Private note', sets: [] }] }],
    },
    analytics: {
      ...context.analytics,
      muscleGroups: Array.from({ length: 20 }, (_, i) => ({ name: `Group ${i}` })),
    },
    exerciseProgression: Array.from({ length: 20 }, (_, i) => ({
      exercise: `Exercise ${i}`,
      latestDate: `2026-01-${String(i + 1).padStart(2, '0')}`,
      performances: Array.from({ length: 20 }, (_, j) => ({
        date: `2026-01-${String(j + 1).padStart(2, '0')}`,
        sets: 2,
        volume: 100,
        estimated1RM: 50,
        rawSet: 'not shared',
      })),
    })),
  };
  const input = analysisInput(many);
  assert.equal(input.history.recentWorkouts, undefined);
  assert.equal(input.analytics.muscleGroups.length, 12);
  assert.equal(input.exerciseProgression.length, 12);
  assert.equal(input.exerciseProgression[0].performances.length, 8);
  assert.doesNotMatch(JSON.stringify(input), /Private note|not shared/);
});

test('requires recorded workout history', () => {
  assert.equal(hasSufficientHistory({ history: { totalWorkoutDays: 0 } }), false);
  assert.equal(hasSufficientHistory(context), true);
});

test('rejects malformed provider output', () => {
  assert.throws(() => parseAnalysis('{}'), /incomplete response/);
  assert.throws(() => parseAnalysis(JSON.stringify({
    summary: ' ', strengthProgression: 'a', consistency: 'b', muscleGroups: 'c', suggestions: ['d', 'e'],
  })), /incomplete response/);
});

test('reports an invalid server credential clearly', async () => {
  await assert.rejects(
    () => generateWorkoutAnalysis(context, {
      env: { OPENAI_API_KEY: 'invalid-key' },
      fetchImpl: async () => ({ ok: false, status: 401 }),
    }),
    (error) => error.code === 'AI_PROVIDER_AUTH' && /server key/.test(error.message)
  );
});

test('distinguishes exhausted API quota from a temporary provider rate limit', async () => {
  const options = { env: { OPENAI_API_KEY: 'test-key' } };
  await assert.rejects(
    () => generateWorkoutAnalysis(context, {
      ...options,
      fetchImpl: async () => ({
        ok: false,
        status: 429,
        json: async () => ({ error: { code: 'credit_balance_exhausted', type: 'insufficient_quota' } }),
      }),
    }),
    (error) => error.code === 'AI_QUOTA_EXCEEDED' && /billing, balance/.test(error.message)
  );
  await assert.rejects(
    () => generateWorkoutAnalysis(context, {
      ...options,
      fetchImpl: async () => ({
        ok: false,
        status: 429,
        json: async () => ({ error: { code: 'rate_limit_exceeded', type: 'rate_limit_exceeded' } }),
      }),
    }),
    (error) => error.code === 'AI_RATE_LIMITED' && /temporarily/.test(error.message)
  );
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

test('reports AI availability only when a nonempty provider key exists', () => {
  assert.equal(isAnalysisConfigured({}), false);
  assert.equal(isAnalysisConfigured({ OPENAI_API_KEY: '   ' }), false);
  assert.equal(isAnalysisConfigured({ OPENAI_API_KEY: 'test-key' }), true);
});
