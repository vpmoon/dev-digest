import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  hasZodFastifySchemaValidationErrors,
} from 'fastify-type-provider-zod';
import { BlastRadius } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';

// --- Fixtures ----------------------------------------------------------------

const validBlastRadius: BlastRadius = {
  changed_symbols: [{ name: 'doWork', file: 'src/work.ts', kind: 'function' }],
  downstream: [
    {
      symbol: 'doWork',
      callers: [{ name: 'callerFn', file: 'src/caller.ts', line: 10 }],
      endpoints_affected: ['GET /api/work'],
      crons_affected: [],
    },
  ],
  summary: '1 symbols · 1 callers · 1 endpoints · 0 crons',
};

// --- App builder for tests ---------------------------------------------------

function makeBlastServiceMock(opts: { notFound?: boolean; result?: BlastRadius } = {}) {
  return vi.fn().mockImplementation(() => ({
    getBlastRadius: opts.notFound
      ? vi.fn().mockRejectedValue(new NotFoundError('Pull request not found'))
      : vi.fn().mockResolvedValue(opts.result ?? validBlastRadius),
  }));
}

async function buildTestApp(opts: { notFound?: boolean; result?: BlastRadius } = {}): Promise<FastifyInstance> {
  const BlastServiceMock = makeBlastServiceMock(opts);
  vi.doMock('./service.js', () => ({ BlastService: BlastServiceMock }));

  const { default: blastRoutes } = await import('./routes.js');

  const app = Fastify({ logger: false });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Attach a minimal container mock to the app instance
  const container = {
    auth: {
      currentUser: vi.fn().mockResolvedValue({ id: 'u1', email: 'you@local', name: 'You' }),
      currentWorkspace: vi.fn().mockResolvedValue({ id: 'ws-1', name: 'default' }),
    },
  } as unknown as Container;

  app.decorate('container', container);

  // Error handler (mirrors app.ts behaviour)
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

  await app.register(blastRoutes);
  await app.ready();
  return app;
}

// ---------------------------------------------------------------------------

describe('GET /pulls/:id/blast', () => {
  let app: FastifyInstance;

  beforeEach(() => {
    vi.resetModules();
  });

  it('(1) 200 response body parses against BlastRadius', async () => {
    app = await buildTestApp({ result: validBlastRadius });

    const res = await app.inject({
      method: 'GET',
      url: '/pulls/00000000-0000-0000-0000-000000000001/blast',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<unknown>();
    const parsed = BlastRadius.safeParse(body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.changed_symbols).toHaveLength(1);
      expect(parsed.data.downstream).toHaveLength(1);
    }
  });

  it('(2) 404 on unknown PR id', async () => {
    app = await buildTestApp({ notFound: true });

    const res = await app.inject({
      method: 'GET',
      url: '/pulls/00000000-0000-0000-0000-000000000099/blast',
    });

    expect(res.statusCode).toBe(404);
    const body = res.json<{ error: { code: string } }>();
    expect(body.error.code).toBe('not_found');
  });

  it('(3) 422 on non-uuid id param', async () => {
    app = await buildTestApp();

    const res = await app.inject({
      method: 'GET',
      url: '/pulls/not-a-uuid/blast',
    });

    // Zod validates params: id must be a UUID → 422 validation error
    expect(res.statusCode).toBe(422);
  });
});
