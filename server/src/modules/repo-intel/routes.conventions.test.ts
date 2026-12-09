import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  hasZodFastifySchemaValidationErrors,
} from 'fastify-type-provider-zod';
import { ConventionsSummary } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const REPO_ID = '00000000-0000-0000-0000-000000000001';

const HAPPY_SUMMARY: ConventionsSummary = {
  repoId: REPO_ID,
  namingPatterns: ['React hooks use camelCase (useXxx): 5 found'],
  fileStructurePatterns: ['index.ts barrel files: 3 found'],
  importPatterns: ['TypeScript file distribution: 10 .ts files, 2 .tsx files'],
  testFilePatterns: ['.test.ts files: 4 found'],
  errorHandlingPatterns: ['Exported error classes (*Error / *Exception): 2 found'],
};

const DEGRADED_SUMMARY: ConventionsSummary = {
  repoId: REPO_ID,
  degraded: true,
  degradedReason: 'no_data',
  namingPatterns: [],
  fileStructurePatterns: [],
  importPatterns: [],
  testFilePatterns: [],
  errorHandlingPatterns: [],
};

// ---------------------------------------------------------------------------
// App builder
// ---------------------------------------------------------------------------

async function buildTestApp(opts: {
  summary: ConventionsSummary;
}): Promise<FastifyInstance> {
  const { summary } = opts;

  const app = Fastify({ logger: false });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      reply.status(422).send({
        error: { code: 'validation_error', message: 'Request validation failed' },
      });
      return;
    }
    const e = err as { statusCode?: number; code?: string; message?: string };
    const statusCode = e.statusCode ?? 500;
    reply.status(statusCode).send({
      error: { code: e.code ?? 'internal_error', message: e.message ?? 'Internal error' },
    });
  });

  const container = {
    auth: {
      currentUser: vi.fn().mockResolvedValue({ id: 'u1', email: 'you@local', name: 'You' }),
      currentWorkspace: vi.fn().mockResolvedValue({ id: 'ws-1', name: 'default' }),
    },
    repoIntel: {
      getConventionsSummary: vi.fn().mockResolvedValue(summary),
      registerIndexJobHandlers: vi.fn(),
    },
    jobs: {
      register: vi.fn(),
    },
  } as unknown as Container;

  app.decorate('container', container);

  // We need to mock RepoIntelService constructor to avoid it touching the DB.
  vi.doMock('./service.js', () => ({
    RepoIntelService: vi.fn().mockImplementation(() => ({
      registerIndexJobHandlers: vi.fn(),
    })),
  }));

  const { default: repoIntelRoutes } = await import('./routes.js');
  await app.register(repoIntelRoutes);
  await app.ready();
  return app;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GET /repos/:id/conventions-summary', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.resetModules();
    if (app) await app.close();
  });

  it('returns 200 with a valid ConventionsSummary body on happy path', async () => {
    app = await buildTestApp({ summary: HAPPY_SUMMARY });

    const res = await app.inject({
      method: 'GET',
      url: `/repos/${REPO_ID}/conventions-summary`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<ConventionsSummary>();
    // Validate body against the Zod schema — no extra keys, no missing keys.
    const parsed = ConventionsSummary.safeParse(body);
    expect(parsed.success).toBe(true);
    expect(body.repoId).toBe(REPO_ID);
    expect(body.namingPatterns.length).toBeGreaterThan(0);
    expect(body.degraded).toBeUndefined();
  });

  it('returns 200 with degraded: true on the degraded path (not 404 or 500)', async () => {
    app = await buildTestApp({ summary: DEGRADED_SUMMARY });

    const res = await app.inject({
      method: 'GET',
      url: `/repos/${REPO_ID}/conventions-summary`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<ConventionsSummary>();
    const parsed = ConventionsSummary.safeParse(body);
    expect(parsed.success).toBe(true);
    expect(body.degraded).toBe(true);
    expect(body.namingPatterns).toEqual([]);
    expect(body.fileStructurePatterns).toEqual([]);
  });

  it('returns 422 when :id is not a valid UUID', async () => {
    app = await buildTestApp({ summary: HAPPY_SUMMARY });

    const res = await app.inject({
      method: 'GET',
      url: '/repos/not-a-uuid/conventions-summary',
    });

    expect(res.statusCode).toBe(422);
  });
});
