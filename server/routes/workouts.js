import { Router } from 'express';
import { pool, query } from '../db.js';
import auth from '../middleware/auth.js';

const router = Router();

// All routes require auth
router.use(auth);

router.get('/bootstrap', async (req, res) => {
  const { date, month } = req.query;
  if (
    typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || typeof month !== 'string' || !/^\d{4}-\d{2}$/.test(month)
  ) {
    return res.status(400).json({ error: 'Invalid bootstrap date or month.' });
  }

  try {
    const result = await query(
      `SELECT
         (SELECT exercises FROM workouts WHERE user_id = $1 AND date = $2) AS workout,
         ARRAY(SELECT TO_CHAR(date, 'YYYY-MM-DD') FROM workouts
               WHERE user_id = $1 ORDER BY date) AS dates`,
      [req.userId, date]
    );
    const { workout, dates } = result.rows[0];
    res.json({
      workout: workout ?? [],
      monthDates: dates.filter((day) => day.startsWith(month)),
      allDates: dates,
    });
  } catch (err) {
    console.error('GET /bootstrap error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Validate date param format (YYYY-MM-DD)
router.param('date', (req, res, next, date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD.' });
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  if (
    Number.isNaN(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== date
  ) {
    return res.status(400).json({ error: 'Invalid calendar date.' });
  }
  next();
});

function validateExercises(exercises) {
  if (!Array.isArray(exercises)) return 'Exercises must be an array.';

  for (const entry of exercises) {
    if (!entry || typeof entry !== 'object' || typeof entry.exercise !== 'string' || !entry.exercise.trim()) {
      return 'Each exercise must have a name.';
    }
    if (!Array.isArray(entry.sets) || entry.sets.length === 0) {
      return 'Each exercise must have at least one set.';
    }

    for (const set of entry.sets) {
      if (!set || typeof set !== 'object') return 'Each set must be an object.';
      if (!Number.isFinite(Number(set.weight)) || Number(set.weight) < 0) {
        return 'Set weight must be a non-negative number.';
      }
      if (!Number.isInteger(Number(set.reps)) || Number(set.reps) <= 0) {
        return 'Set reps must be a positive whole number.';
      }
      if (set.drops !== undefined) {
        if (!Array.isArray(set.drops) || set.drops.length === 0) {
          return 'Drop stages must be a non-empty array.';
        }
        for (const drop of set.drops) {
          if (
            !drop
            || !Number.isFinite(Number(drop.weight))
            || Number(drop.weight) < 0
            || !Number.isInteger(Number(drop.reps))
            || Number(drop.reps) <= 0
          ) {
            return 'Drop stage weight and reps must be valid positive values.';
          }
        }
      }
    }
  }

  return null;
}

export function validateDraft(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    return 'Draft must be an object.';
  }
  const fields = ['weight', 'reps'];
  for (const field of fields) {
    if (draft[field] !== undefined && typeof draft[field] !== 'string') {
      return `Draft ${field} must be a string.`;
    }
  }
  if (draft.weightUnit !== undefined && !['kg', 'lbs'].includes(draft.weightUnit)) {
    return 'Draft weight unit is invalid.';
  }
  if (draft.isDropSet !== undefined && typeof draft.isDropSet !== 'boolean') {
    return 'Draft set type is invalid.';
  }
  if (draft.dropStages !== undefined) {
    if (!Array.isArray(draft.dropStages) || draft.dropStages.length > 12) {
      return 'Draft drop stages are invalid.';
    }
    if (draft.dropStages.some((stage) => (
      !stage || typeof stage !== 'object'
      || (stage.weight !== undefined && typeof stage.weight !== 'string')
      || (stage.reps !== undefined && typeof stage.reps !== 'string')
    ))) {
      return 'Draft drop stages are invalid.';
    }
  }
  return null;
}

// Drafts are authenticated and stored server-side so unfinished workout data
// is not placed in browser storage.
router.get('/drafts/:date/:exerciseName', async (req, res) => {
  try {
    const result = await query(
      `SELECT draft FROM workout_drafts
       WHERE user_id = $1 AND date = $2 AND exercise_name = $3`,
      [req.userId, req.params.date, req.params.exerciseName]
    );
    res.json(result.rows[0]?.draft || null);
  } catch (err) {
    console.error('GET /drafts error:', err.message);
    res.status(500).json({ error: 'Unable to load workout draft' });
  }
});

router.put('/drafts/:date/:exerciseName', async (req, res) => {
  const validationError = validateDraft(req.body?.draft);
  if (validationError) return res.status(400).json({ error: validationError });

  try {
    const result = await query(
      `INSERT INTO workout_drafts (user_id, date, exercise_name, draft, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW())
       ON CONFLICT (user_id, date, exercise_name) DO UPDATE
         SET draft = EXCLUDED.draft, updated_at = NOW()
       RETURNING draft`,
      [req.userId, req.params.date, req.params.exerciseName, JSON.stringify(req.body.draft)]
    );
    res.json(result.rows[0].draft);
  } catch (err) {
    console.error('PUT /drafts error:', err.message);
    res.status(500).json({ error: 'Unable to save workout draft' });
  }
});

router.delete('/drafts/:date/:exerciseName', async (req, res) => {
  try {
    await query(
      'DELETE FROM workout_drafts WHERE user_id = $1 AND date = $2 AND exercise_name = $3',
      [req.userId, req.params.date, req.params.exerciseName]
    );
    res.json({ success: true });
  } catch (err) {
    console.error('DELETE /drafts error:', err.message);
    res.status(500).json({ error: 'Unable to clear workout draft' });
  }
});

// GET /api/workouts/dates?month=2026-07
// Returns array of date strings that have workouts
router.get('/dates', async (req, res) => {
  try {
    const { month } = req.query; // e.g. '2026-07'

    let result;
    if (month) {
      if (!/^\d{4}-\d{2}$/.test(month)) {
        return res.status(400).json({ error: 'Invalid month format. Expected YYYY-MM.' });
      }
      const monthStart = `${month}-01`;
      const nextMonth = new Date(`${monthStart}T00:00:00Z`);
      nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
      result = await query(
        `SELECT TO_CHAR(date, 'YYYY-MM-DD') AS date FROM workouts
         WHERE user_id = $1 AND date >= $2 AND date < $3
         ORDER BY date`,
        [req.userId, monthStart, nextMonth.toISOString().slice(0, 10)]
      );
    } else {
      result = await query(
        `SELECT TO_CHAR(date, 'YYYY-MM-DD') AS date FROM workouts
         WHERE user_id = $1
         ORDER BY date`,
        [req.userId]
      );
    }

    const dates = result.rows.map((r) => r.date);
    res.json(dates);
  } catch (err) {
    console.error('GET /dates error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/workouts/prs
// Returns all personal records grouped by exercise
router.get('/prs', async (req, res) => {
  try {
    // Unnest exercises, sets, and drop stages so a drop set contributes the
    // reps performed at each weight rather than its aggregate set reps.
    const result = await query(
      `WITH exploded AS (
        SELECT
          TO_CHAR(w.date, 'YYYY-MM-DD') AS date,
          ex->>'exercise'  AS exercise,
          ex->>'bodyPart'  AS body_part,
          (stage->>'weight')::numeric AS weight,
          (stage->>'reps')::integer   AS reps
        FROM workouts w,
             jsonb_array_elements(w.exercises) AS ex,
             jsonb_array_elements(ex->'sets') AS s,
             LATERAL jsonb_array_elements(
               CASE
                 WHEN jsonb_typeof(s->'drops') = 'array'
                   AND jsonb_array_length(s->'drops') > 0
                 THEN s->'drops'
                 ELSE jsonb_build_array(
                   jsonb_build_object(
                     'weight', s->>'weight',
                     'reps', s->>'reps'
                   )
                 )
               END
             ) AS stage
        WHERE w.user_id = $1
      ),
      ranked AS (
        SELECT *,
               ROW_NUMBER() OVER (
                 PARTITION BY exercise
                 ORDER BY weight DESC, reps DESC
               ) AS rn
        FROM exploded
      )
      SELECT exercise, weight, reps, body_part, date
      FROM ranked
      WHERE rn = 1`,
      [req.userId]
    );

    const prs = {};
    result.rows.forEach((row) => {
      prs[row.exercise] = {
        weight: Number(row.weight),
        reps: row.reps,
        bodyPart: row.body_part,
        date: row.date,
      };
    });

    res.json(prs);
  } catch (err) {
    console.error('GET /prs error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// Apply a set change to the latest day while holding one transaction lock.
router.post('/:date/sets', async (req, res) => {
  const { operationId, action, exercise, bodyPart, set, setIndex, expectedSet } = req.body || {};
  if (!/^[0-9a-f-]{36}$/i.test(operationId || '')
    || !['add', 'update', 'remove'].includes(action)
    || typeof exercise !== 'string' || !exercise.trim()
    || (action !== 'add' && (!Number.isInteger(setIndex) || setIndex < 0))
    || (action === 'add' && validateExercises([{ exercise, bodyPart, sets: [set] }]))) {
    return res.status(400).json({ error: 'Invalid set mutation.' });
  }

  const client = await pool.connect().catch(() => null);
  if (!client) return res.status(503).json({ error: 'Database unavailable' });
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [req.userId, req.params.date]);
    const prior = await client.query(
      'SELECT result FROM workout_mutations WHERE user_id = $1 AND operation_id = $2',
      [req.userId, operationId]
    );
    if (prior.rows.length) {
      await client.query('COMMIT');
      return res.json(prior.rows[0].result);
    }
    const current = await client.query(
      'SELECT exercises FROM workouts WHERE user_id = $1 AND date = $2',
      [req.userId, req.params.date]
    );
    const exercises = current.rows[0]?.exercises || [];
    const entry = exercises.find((item) => item.exercise === exercise);
    if (action === 'add') {
      if (entry) entry.sets.push(set);
      else exercises.push({ exercise, bodyPart, sets: [set] });
    } else {
      if (!entry?.sets[setIndex] || JSON.stringify(entry.sets[setIndex]) !== JSON.stringify(expectedSet)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This set changed on another device. Reload the day and try again.' });
      }
      if (action === 'update') entry.sets[setIndex] = set;
      else {
        entry.sets.splice(setIndex, 1);
        if (!entry.sets.length) exercises.splice(exercises.indexOf(entry), 1);
      }
    }
    const validationError = validateExercises(exercises);
    if (validationError) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: validationError });
    }
    if (exercises.length) {
      await client.query(
        `INSERT INTO workouts (user_id, date, exercises) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (user_id, date) DO UPDATE SET exercises = EXCLUDED.exercises, updated_at = NOW()`,
        [req.userId, req.params.date, JSON.stringify(exercises)]
      );
    } else {
      await client.query('DELETE FROM workouts WHERE user_id = $1 AND date = $2', [req.userId, req.params.date]);
    }
    await client.query(
      'INSERT INTO workout_mutations (user_id, operation_id, result) VALUES ($1, $2, $3::jsonb)',
      [req.userId, operationId, JSON.stringify(exercises)]
    );
    await client.query('COMMIT');
    res.json(exercises);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('POST /:date/sets error:', err.message);
    res.status(500).json({ error: 'Unable to save set' });
  } finally {
    client.release();
  }
});

// GET /api/workouts/:date
// Returns exercises array for a specific date
router.get('/:date', async (req, res) => {
  try {
    const result = await query(
      'SELECT exercises FROM workouts WHERE user_id = $1 AND date = $2',
      [req.userId, req.params.date]
    );
    res.json(result.rows.length > 0 ? result.rows[0].exercises : []);
  } catch (err) {
    console.error('GET /:date error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/workouts/:date
// Save/update exercises for a date
router.post('/:date', async (req, res) => {
  try {
    const { exercises, exercise, bodyPart, sets } = req.body;
    const userId = req.userId;
    const date = req.params.date;

    let finalExercises;

    if (Array.isArray(exercises)) {
      const validationError = validateExercises(exercises);
      if (validationError) {
        return res.status(400).json({ error: validationError });
      }
      // Full replacement of the exercises array
      if (exercises.length === 0) {
        // Delete the workout row entirely
        await query('DELETE FROM workouts WHERE user_id = $1 AND date = $2', [userId, date]);
        return res.json([]);
      }

      const result = await query(
        `INSERT INTO workouts (user_id, date, exercises)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (user_id, date) DO UPDATE
           SET exercises = $3::jsonb, updated_at = NOW()
         RETURNING exercises`,
        [userId, date, JSON.stringify(exercises)]
      );
      finalExercises = result.rows[0].exercises;
    } else if (exercise) {
      if (Array.isArray(sets) && sets.length > 0) {
        const validationError = validateExercises([{ exercise, bodyPart, sets }]);
        if (validationError) {
          return res.status(400).json({ error: validationError });
        }
        // Add or update a single exercise within the workout
        // First, try to get existing workout
        const existing = await query(
          'SELECT exercises FROM workouts WHERE user_id = $1 AND date = $2',
          [userId, date]
        );

        let updatedExercises;
        if (existing.rows.length > 0) {
          updatedExercises = existing.rows[0].exercises;
          const idx = updatedExercises.findIndex((e) => e.exercise === exercise);
          if (idx >= 0) {
            updatedExercises[idx].sets = sets;
            updatedExercises[idx].bodyPart = bodyPart;
          } else {
            updatedExercises.push({ exercise, bodyPart, sets });
          }
        } else {
          updatedExercises = [{ exercise, bodyPart, sets }];
        }

        const result = await query(
          `INSERT INTO workouts (user_id, date, exercises)
           VALUES ($1, $2, $3::jsonb)
           ON CONFLICT (user_id, date) DO UPDATE
             SET exercises = $3::jsonb, updated_at = NOW()
           RETURNING exercises`,
          [userId, date, JSON.stringify(updatedExercises)]
        );
        finalExercises = result.rows[0].exercises;
      } else {
        // Remove a specific exercise from the workout
        const existing = await query(
          'SELECT exercises FROM workouts WHERE user_id = $1 AND date = $2',
          [userId, date]
        );

        if (existing.rows.length === 0) {
          return res.json([]);
        }

        const updatedExercises = existing.rows[0].exercises.filter(
          (e) => e.exercise !== exercise
        );

        if (updatedExercises.length === 0) {
          await query('DELETE FROM workouts WHERE user_id = $1 AND date = $2', [userId, date]);
          return res.json([]);
        }

        const result = await query(
          `UPDATE workouts SET exercises = $3::jsonb, updated_at = NOW()
           WHERE user_id = $1 AND date = $2
           RETURNING exercises`,
          [userId, date, JSON.stringify(updatedExercises)]
        );
        finalExercises = result.rows[0].exercises;
      }
    } else {
      return res.status(400).json({ error: 'Invalid request body' });
    }

    res.json(finalExercises);
  } catch (err) {
    console.error('POST /:date error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
