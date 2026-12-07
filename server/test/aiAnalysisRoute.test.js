import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import aiAnalysisRoutes from '../routes/aiAnalysis.js';

test('AI status is authenticated and an unconfigured request does not query workouts', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousKey = process.env.OPENAI_API_KEY;
  process.env.JWT_SECRET = 'ai-route-test-secret';
  delete process.env.OPENAI_API_KEY;
  const app = express();
  app.use('/api/ai-analysis', aiAnalysisRoutes);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });

  try {
    const base = `http://127.0.0.1:${server.address().port}/api/ai-analysis`;
    const unauthenticated = await fetch(`${base}/status`);
    assert.equal(unauthenticated.status, 401);

    const token = jwt.sign({ id: '11111111-1111-4111-8111-111111111111' }, process.env.JWT_SECRET);
    const headers = { Authorization: `Bearer ${token}` };
    const status = await fetch(`${base}/status`, { headers });
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), { available: false });

    const analysis = await fetch(base, { method: 'POST', headers });
    assert.equal(analysis.status, 503);
    assert.equal((await analysis.json()).code, 'AI_NOT_CONFIGURED');

    process.env.OPENAI_API_KEY = 'test-key';
    const configured = await fetch(`${base}/status`, { headers });
    assert.deepEqual(await configured.json(), { available: true });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
});
