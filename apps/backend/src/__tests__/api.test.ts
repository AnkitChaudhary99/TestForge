import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { prisma } from '../db/prisma.js';
import { env } from '../config/env.js';
import { runOrchestrator } from '../services/runOrchestrator.js';

describe('Backend REST API Integration & Security Validation', () => {
  const app = createApp();
  let tempStorage: string;
  const origStorage = env.storageDir;

  beforeAll(async () => {
    tempStorage = await fs.mkdtemp(path.join(os.tmpdir(), 'testforge-api-'));
    env.storageDir = tempStorage;
  });

  afterAll(async () => {
    env.storageDir = origStorage;
    vi.restoreAllMocks();
    await fs.rm(tempStorage, { recursive: true, force: true }).catch(() => undefined);
  });

  it('GET /api/health returns service metadata', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.service).toBe('testforge-backend');
  });

  it('POST /api/runs rejects malformed URLs with HTTP 400', async () => {
    const res = await request(app)
      .post('/api/runs')
      .set('x-test-bypass-auth', 'true')
      .send({ targetUrl: 'not-a-valid-url' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('POST /api/runs blocks cloud metadata SSRF targets with HTTP 400', async () => {
    const res = await request(app)
      .post('/api/runs')
      .set('x-test-bypass-auth', 'true')
      .send({ targetUrl: 'http://169.254.169.254/latest/meta-data/' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toMatch(/metadata|SSRF|prohibited/i);
  });

  it('GET /api/screenshots rejects path traversal attempts with HTTP 400', async () => {
    const res = await request(app).get('/api/screenshots/run1/..%2F..%2Fetc%2Fpasswd.png');
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('GET /api/unknown returns structured 404 JSON', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('rejects report downloads with HTTP 409 when stored JSON runId does not match requested runId', async () => {
    const requestedId = 'cmxhvep3f0030dulgt4tubghw';
    const staleId = 'cmxhv2cbh0000dulgy7gtyygz';
    const reportDir = path.join(tempStorage, 'reports', requestedId);
    await fs.mkdir(reportDir, { recursive: true });
    const jsonPath = path.join(reportDir, 'report.json');
    const htmlPath = path.join(reportDir, 'report.html');
    await fs.writeFile(
      jsonPath,
      JSON.stringify({ summary: { runId: staleId } }),
      'utf-8'
    );
    await fs.writeFile(htmlPath, '<html></html>', 'utf-8');

    const spy = vi.spyOn(prisma.testReport, 'findUnique').mockResolvedValue({
      id: 'rep_1',
      runId: requestedId,
      htmlPath,
      jsonPath,
      summary: {},
      generatedAt: new Date(),
    } as never);

    const metaRes = await request(app)
      .get(`/api/runs/${requestedId}/report`)
      .set('x-test-bypass-auth', 'true');
    expect(metaRes.status).toBe(409);
    expect(metaRes.body.error.message).toContain(staleId);

    const jsonRes = await request(app)
      .get(`/api/runs/${requestedId}/report/json`)
      .set('x-test-bypass-auth', 'true');
    expect(jsonRes.status).toBe(409);

    // Fix file to match requestedId and confirm no-store cache header + 200
    await fs.writeFile(
      jsonPath,
      JSON.stringify({ summary: { runId: requestedId, passRatePercent: 100 } }),
      'utf-8'
    );
    const okRes = await request(app)
      .get(`/api/runs/${requestedId}/report/json`)
      .set('x-test-bypass-auth', 'true');
    expect(okRes.status).toBe(200);
    expect(okRes.headers['cache-control']).toContain('no-store');
    expect(JSON.parse(okRes.text).summary.runId).toBe(requestedId);

    spy.mockRestore();
  });

  it('POST /api/runs validates auth configs, blocks SSRF loginUrl, and persists redacted auth credentials', async () => {
    const ssrfRes = await request(app)
      .post('/api/runs')
      .set('x-test-bypass-auth', 'true')
      .send({
        targetUrl: 'https://example.com/dashboard',
        auth: {
          mode: 'form_login',
          loginUrl: 'http://169.254.169.254/login',
          username: 'alice',
          password: 'secret',
        },
      });
    expect(ssrfRes.status).toBe(400);

    const prevKey = env.geminiApiKey;
    env.geminiApiKey = 'test-dummy-key';

    let capturedDbData: Record<string, unknown> | undefined;
    let capturedLiveAuth: Record<string, unknown> | undefined;

    const createSpy = vi
      .spyOn(prisma.testRun, 'create')
      .mockImplementation((async (args: { data: Record<string, unknown> }) => {
        capturedDbData = args.data;
        return {
          id: 'run_auth_redacted_1',
          targetUrl: args.data.targetUrl,
          status: args.data.status,
          configuration: args.data.configuration,
          agentExecutions: [],
        };
      }) as never);

    const execSpy = vi
      .spyOn(
        runOrchestrator as unknown as {
          executeRun: (
            runId: string,
            config: { auth?: Record<string, unknown> }
          ) => Promise<void>;
        },
        'executeRun'
      )
      .mockImplementation(async (_runId, config) => {
        capturedLiveAuth = config.auth;
      });

    try {
      const formRes = await request(app)
        .post('/api/runs')
        .set('x-test-bypass-auth', 'true')
        .send({
          targetUrl: 'https://example.com/dashboard',
          auth: {
            mode: 'form_login',
            loginUrl: 'https://example.com/login',
            username: 'alice',
            password: 'very-secret-password',
          },
        });

      expect(formRes.status).toBe(201);
      expect(formRes.body.success).toBe(true);
      const persistedConfig = capturedDbData?.configuration as {
        auth?: { password?: string; username?: string; mode?: string };
      };
      expect(persistedConfig?.auth?.mode).toBe('form_login');
      expect(persistedConfig?.auth?.username).toBe('alice');
      expect(persistedConfig?.auth?.password).toBe('********');
      expect(formRes.body.data.configuration.auth.password).toBe('********');
      // Live in-memory execution config still receives raw credentials
      expect(capturedLiveAuth?.password).toBe('very-secret-password');
    } finally {
      createSpy.mockRestore();
      execSpy.mockRestore();
      env.geminiApiKey = prevKey;
    }
  });

  it('rejects unauthenticated /api/runs and /api/reports with 401 and supports full signup, login, /me, authenticated POST /api/runs, and logout', async () => {
    // 1. Unauthenticated requests to protected routes return 401
    const unauthRuns = await request(app).get('/api/runs');
    expect(unauthRuns.status).toBe(401);
    const unauthReports = await request(app).get('/api/reports');
    expect(unauthReports.status).toBe(401);
    const unauthMe = await request(app).get('/api/auth/me');
    expect(unauthMe.status).toBe(401);

    const usersById = new Map<
      string,
      { id: string; name: string; email: string; passwordHash: string }
    >();
    const usersByEmail = new Map<
      string,
      { id: string; name: string; email: string; passwordHash: string }
    >();

    const findUserSpy = vi
      .spyOn(prisma.user, 'findUnique')
      .mockImplementation((async (args: {
        where: { id?: string; email?: string };
        select?: Record<string, boolean>;
      }) => {
        const found = args.where.email
          ? usersByEmail.get(args.where.email)
          : args.where.id
            ? usersById.get(args.where.id)
            : undefined;
        if (!found) return null;
        if (args.select) {
          return {
            id: found.id,
            name: found.name,
            email: found.email,
          };
        }
        return found;
      }) as never);

    const createUserSpy = vi
      .spyOn(prisma.user, 'create')
      .mockImplementation((async (args: {
        data: { name: string; email: string; passwordHash: string };
      }) => {
        const created = {
          id: `user_${usersById.size + 1}`,
          name: args.data.name,
          email: args.data.email,
          passwordHash: args.data.passwordHash,
        };
        usersById.set(created.id, created);
        usersByEmail.set(created.email, created);
        return {
          id: created.id,
          name: created.name,
          email: created.email,
        };
      }) as never);

    const prevKey = env.geminiApiKey;
    env.geminiApiKey = 'test-dummy-key';
    let capturedRunUserId: string | null | undefined;

    const createRunSpy = vi
      .spyOn(prisma.testRun, 'create')
      .mockImplementation((async (args: { data: Record<string, unknown> }) => {
        capturedRunUserId = args.data.userId as string | null | undefined;
        return {
          id: 'run_authed_user_1',
          userId: args.data.userId,
          targetUrl: args.data.targetUrl,
          status: args.data.status,
          configuration: args.data.configuration,
          agentExecutions: [],
        };
      }) as never);

    const execSpy = vi
      .spyOn(
        runOrchestrator as unknown as {
          executeRun: () => Promise<void>;
        },
        'executeRun'
      )
      .mockResolvedValue(undefined);

    try {
      const agent = request.agent(app);

      // 2. Reject short password on signup
      const badSignup = await agent.post('/api/auth/signup').send({
        name: 'Alice Tester',
        email: 'alice@example.com',
        password: 'short',
      });
      expect(badSignup.status).toBe(400);

      // 3. Successful signup sets HttpOnly session cookie & returns user
      const signupRes = await agent.post('/api/auth/signup').send({
        name: 'Alice Tester',
        email: 'Alice@Example.com',
        password: 'password1234',
      });
      expect(signupRes.status).toBe(201);
      expect(signupRes.body.data.user).toEqual({
        id: 'user_1',
        name: 'Alice Tester',
        email: 'alice@example.com',
      });
      expect(signupRes.headers['set-cookie']?.[0]).toContain('testforge_session=');
      expect(signupRes.headers['set-cookie']?.[0]).toContain('HttpOnly');

      // 4. GET /api/auth/me returns signed-in user via session cookie
      const meRes = await agent.get('/api/auth/me');
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.email).toBe('alice@example.com');

      // 5. Authenticated POST /api/runs associates run with req.user.id
      const runRes = await agent.post('/api/runs').send({
        targetUrl: 'https://example.com',
      });
      expect(runRes.status).toBe(201);
      expect(capturedRunUserId).toBe('user_1');

      // 6. Logout clears session cookie so subsequent /me returns 401
      const logoutRes = await agent.post('/api/auth/logout');
      expect(logoutRes.status).toBe(200);
      const afterLogoutMe = await agent.get('/api/auth/me');
      expect(afterLogoutMe.status).toBe(401);

      // 7. Login verifies password hash (rejects wrong password, accepts right password)
      const badLogin = await agent.post('/api/auth/login').send({
        email: 'alice@example.com',
        password: 'wrong-password',
      });
      expect(badLogin.status).toBe(401);

      const loginRes = await agent.post('/api/auth/login').send({
        email: 'alice@example.com',
        password: 'password1234',
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.user.id).toBe('user_1');
      expect(loginRes.body.data.token).toBeTruthy();

      // 8. Bearer token auth works on /api/auth/me
      const bearerMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.data.token}`);
      expect(bearerMe.status).toBe(200);
      expect(bearerMe.body.data.user.id).toBe('user_1');
    } finally {
      findUserSpy.mockRestore();
      createUserSpy.mockRestore();
      createRunSpy.mockRestore();
      execSpy.mockRestore();
      env.geminiApiKey = prevKey;
    }
  });
});
