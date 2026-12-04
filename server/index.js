import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import requestLogger from './middleware/logging.js';
import performanceMiddleware from './middleware/performance.js';
import { initDb, closeDb, query } from './db.js';
import authRoutes from './routes/auth.js';
import workoutRoutes from './routes/workouts.js';
import analyticsRoutes from './routes/analytics.js';
import aiContextRoutes from './routes/aiContext.js';
import profileRoutes from './routes/profile.js';
import aiAnalysisRoutes from './routes/aiAnalysis.js';

const app = express();
const PORT = process.env.PORT || 5000;
let server;

// Middleware
const allowedOrigins = (process.env.FRONTEND_URLS || process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));
app.use(express.json());
app.use(requestLogger);
app.use(performanceMiddleware);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/workouts', workoutRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/ai-context', aiContextRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/ai-analysis', aiAnalysisRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', release: process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || 'local' });
});

app.get('/api/ready', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ready' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('💥 Unhandled error:', err.stack || err);
  res.status(500).json({ error: 'Internal server error' });
});

function shutdown(reason, code = 0) {
  console.warn(reason);

  closeDb()
    .catch((err) => {
      console.error('❌ Error while closing PostgreSQL pool:', err.message);
    })
    .finally(() => {
      if (server) {
        server.close(() => process.exit(code));
        return;
      }

      process.exit(code);
    });
}

process.on('SIGINT', () => shutdown('🛑 Received SIGINT, shutting down gracefully...'));
process.on('SIGTERM', () => shutdown('🛑 Received SIGTERM, shutting down gracefully...'));

// Connect to PostgreSQL and start server
async function start() {
  const startedAt = process.hrtime.bigint();
  try {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL environment variable is missing.');
    }
    if (!process.env.JWT_SECRET) {
      throw new Error('JWT_SECRET environment variable is missing.');
    }
    console.log('🔌 Connecting to PostgreSQL...');
    await initDb();
    console.log('✅ Connected to PostgreSQL — tables ready');
    server = app.listen(PORT, () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      console.log(`🚀 Server running on http://localhost:${PORT}`);
      console.info(`[perf] server_ready duration_ms=${Math.round(durationMs * 100) / 100}`);
    });
  } catch (err) {
    console.error('❌ PostgreSQL connection failed:', err.message);
    process.exit(1);
  }
}

start();
