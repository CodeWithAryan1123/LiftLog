import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import workoutRoutes, { isValidDate } from '../routes/workouts.js';

test('validates actual calendar dates before workout lookup', () => {
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2025-02-29'), false);
  assert.equal(isValidDate('2026-13-01'), false);
  assert.equal(isValidDate('2026-12-04'), true);
});

test('outdated whole-day writes are rejected without touching the database', async () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'route-test-secret';
  const app = express();
  app.use(express.json());
  app.use('/api/workouts', workoutRoutes);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });
  try {
    const port = server.address().port;
    const token = jwt.sign({ id: '11111111-1111-4111-8111-111111111111' }, process.env.JWT_SECRET);
    const response = await fetch(`http://127.0.0.1:${port}/api/workouts/2026-12-04`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ exercises: [] }),
    });
    assert.equal(response.status, 410);
    assert.equal((await response.json()).code, 'WORKOUT_EDITOR_OUTDATED');

    const invalid = await fetch(`http://127.0.0.1:${port}/api/workouts/bootstrap?date=2026-02-30&month=2026-02`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(invalid.status, 400);

    const invalidMonth = await fetch(`http://127.0.0.1:${port}/api/workouts/bootstrap?date=2026-12-04&month=2026-13`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(invalidMonth.status, 400);

    const invalidOperation = await fetch(`http://127.0.0.1:${port}/api/workouts/2026-12-04/sets`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', exercise: 'Squat', operationId: '------------------------------------' }),
    });
    assert.equal(invalidOperation.status, 400);

    const unauthenticated = await fetch(`http://127.0.0.1:${port}/api/workouts/2026-12-04`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exercises: [] }),
    });
    assert.equal(unauthenticated.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
