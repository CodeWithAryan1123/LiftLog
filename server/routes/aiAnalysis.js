import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { query } from '../db.js';
import auth from '../middleware/auth.js';
import { getWorkoutContext } from '../services/workoutContext.js';
import {
  generateWorkoutAnalysis,
  hasSufficientHistory,
  isAnalysisConfigured,
} from '../services/workoutAnalysis.js';

const router = Router();
router.use(auth);

const analysisLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 6,
  keyGenerator: (req) => req.userId,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'AI coach limit reached. Please try again in an hour.', code: 'AI_RATE_LIMITED' },
});

router.get('/status', (_req, res) => {
  res.json({ available: isAnalysisConfigured() });
});

router.post('/', analysisLimiter, async (req, res) => {
  try {
    if (!isAnalysisConfigured()) {
      return res.status(503).json({
        error: 'AI coach is not configured yet. Ask the project owner to enable it.',
        code: 'AI_NOT_CONFIGURED',
      });
    }
    const context = await getWorkoutContext(req.userId, query);
    if (!hasSufficientHistory(context)) {
      return res.status(422).json({
        error: 'Log at least one completed workout before requesting an analysis.',
        code: 'INSUFFICIENT_HISTORY',
      });
    }

    const analysis = await generateWorkoutAnalysis(context);
    return res.json({
      analysis,
      context,
      history: {
        totalWorkoutDays: context.history.totalWorkoutDays,
        firstWorkoutDate: context.history.firstWorkoutDate,
        latestWorkoutDate: context.history.latestWorkoutDate,
      },
    });
  } catch (err) {
    if (err.code === 'AI_NOT_CONFIGURED') {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    if (err.code === 'AI_RATE_LIMITED') {
      return res.status(429).json({ error: err.message, code: err.code });
    }
    if (err.code === 'AI_QUOTA_EXCEEDED') {
      return res.status(503).json({ error: err.message, code: err.code });
    }
    if (err.code === 'AI_PROVIDER_ERROR' || err.code === 'AI_INVALID_RESPONSE' || err.code === 'AI_PROVIDER_AUTH') {
      console.error('POST /ai-analysis provider error:', err.message);
      return res.status(502).json({ error: err.message, code: err.code });
    }
    console.error('POST /ai-analysis error:', err.message);
    return res.status(500).json({ error: 'Unable to generate workout analysis' });
  }
});

export default router;
