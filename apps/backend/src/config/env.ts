import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..', '..');

dotenv.config({ path: path.join(repoRoot, '.env') });

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  storageDir: path.resolve(repoRoot, process.env.STORAGE_DIR || './storage'),
  allowLocalTargets: process.env.ALLOW_LOCAL_TEST_TARGETS === 'true',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  navigationTimeoutMs:
    Number(process.env.TESTFORGE_NAV_TIMEOUT_MS || process.env.DEFAULT_TIMEOUT_MS) ||
    25000,
  databaseUrl: process.env.DATABASE_URL || '',
  sessionSecret:
    process.env.SESSION_SECRET ||
    process.env.AUTH_SECRET ||
    'testforge-dev-session-secret-change-in-production',
};
