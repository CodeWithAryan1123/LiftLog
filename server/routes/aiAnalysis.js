import { Router } from 'express';
import { query } from '../db.js';
import auth from '../middleware/auth.js';
import { getWorkoutContext } from '../services/workoutContext.js';
import {
  generateWorkoutAnalysis,
  hasSufficientHistory,
} from '../services/workoutAnalysis.js';

const router = Router();
router.use(auth);

router.post('/', async (req, res) => {
  try {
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
    if (err.code === 'AI_PROVIDER_ERROR' || err.code === 'AI_INVALID_RESPONSE') {
      console.error('POST /ai-analysis provider error:', err.message);
      return res.status(502).json({ error: err.message, code: err.code });
    }
    console.error('POST /ai-analysis error:', err.message);
    return res.status(500).json({ error: 'Unable to generate workout analysis' });
  }
});

export default router;
