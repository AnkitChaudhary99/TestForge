import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { prisma } from './db/prisma.js';
import { errorHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.js';
import { runsRouter } from './routes/runs.js';
import { screenshotsRouter } from './routes/screenshots.js';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: env.corsOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  app.get('/api/health', async (_req, res) => {
    let database = 'ok';
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      database = 'unreachable';
    }
    res.json({
      success: true,
      data: {
        status: 'ok',
        service: 'testforge-backend',
        database,
        geminiConfigured:
          Boolean(env.geminiApiKey) &&
          env.geminiApiKey !== 'your-gemini-api-key-here',
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api', runsRouter);
  app.use('/api/screenshots', screenshotsRouter);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { message: 'Endpoint not found' },
    });
  });

  app.use(errorHandler);

  return app;
}
