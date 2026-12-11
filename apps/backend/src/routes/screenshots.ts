import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { env } from '../config/env.js';
import { HttpError } from '../middleware/errorHandler.js';

export const screenshotsRouter = Router();

screenshotsRouter.get('/:runId/:filename', async (req, res, next) => {
  try {
    const rawRunId = req.params.runId;
    const rawFilename = req.params.filename;
    const runId = Array.isArray(rawRunId) ? rawRunId[0] : rawRunId;
    const filename = Array.isArray(rawFilename) ? rawFilename[0] : rawFilename;
    if (
      !/^[a-zA-Z0-9_-]+$/.test(runId) ||
      !/^[a-zA-Z0-9_.-]+\.png$/i.test(filename)
    ) {
      throw new HttpError(400, 'Invalid screenshot identifier');
    }

    const baseDir = path.resolve(env.storageDir, 'screenshots', runId);
    const fullPath = path.resolve(baseDir, filename);

    if (!fullPath.startsWith(baseDir + path.sep)) {
      throw new HttpError(403, 'Invalid screenshot path');
    }

    await fs.access(fullPath);
    res.setHeader('Content-Type', 'image/png');
    res.sendFile(fullPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      next(new HttpError(404, 'Screenshot not found'));
      return;
    }
    next(err);
  }
});
