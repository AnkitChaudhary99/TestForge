import { Router } from 'express';
import {
  cancelRun,
  createRun,
  downloadHtmlReport,
  downloadJsonReport,
  getAnalyticsOverview,
  getRunById,
  getRunExploration,
  getRunLogs,
  getRunReportMetadata,
  getRunTests,
  listReports,
  listRuns,
  streamRunEvents,
} from '../controllers/runsController.js';

import { requireAuth } from '../middleware/auth.js';

export const runsRouter = Router();

runsRouter.get('/analytics/overview', requireAuth, getAnalyticsOverview);
runsRouter.get('/reports', requireAuth, listReports);

runsRouter.post('/runs', requireAuth, createRun);
runsRouter.get('/runs', requireAuth, listRuns);
runsRouter.get('/runs/:id', requireAuth, getRunById);
runsRouter.get('/runs/:id/events', requireAuth, streamRunEvents);
runsRouter.get('/runs/:id/tests', requireAuth, getRunTests);
runsRouter.get('/runs/:id/exploration', requireAuth, getRunExploration);
runsRouter.get('/runs/:id/logs', requireAuth, getRunLogs);
runsRouter.get('/runs/:id/report', requireAuth, getRunReportMetadata);
runsRouter.get('/runs/:id/report/html', requireAuth, downloadHtmlReport);
runsRouter.get('/runs/:id/report/json', requireAuth, downloadJsonReport);
runsRouter.post('/runs/:id/cancel', requireAuth, cancelRun);
