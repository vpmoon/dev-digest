/**
 * Integration tests for GET/POST /pulls/:id/brief (S4 / REQ-1,2,11).
 * Uses Testcontainers Postgres + Fastify inject.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { PrBriefRecord, PrBriefLlmOutput } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/** A valid LLM fixture for the brief extraction. */
const BRIEF_LLM_FIXTURE: PrBriefLlmOutput = {
  summary: 'This PR adds rate limiting to the API.',
  risk_areas: [
    {
      kind: 'security',
      title: 'Hardcoded secret',
      explanation: 'Live Stripe key committed in plaintext.',
      severity: 'high',
      file_refs: ['src/config.ts'],
    },
  ],
  review_focus: [
    { file: 'src/config.ts', line: 11, reason: 'Live Stripe key committed in plaintext' },
  ],
};

/**
 * An LLM fixture that will cause Zod validation to fail when processed
 * by BriefExtractor (review_focus has invalid file for grounding — stripped → empty).
 * We use a totally invalid structure to force extraction failure.
 */
const FAILING_LLM_FIXTURE = null; // null will not parse as PrBriefLlmOutput

let repoSeq = 0;

async function setupRepoAndPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `brief-api-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 1,
      title: 'Add rate limiting',
      author: 'dev',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'abc123',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
      body: 'Closes #471.',
    })
    .returning();
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n+  stripeKey: "sk_live_xxx",',
  });
  return { repo: repo!, pr: pr! };
}

d('Brief routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });

  afterAll(async () => {
    await pg?.stop();
  });

  function appWith(structured: unknown, provider: 'openai' | 'anthropic' = 'openai') {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        llm: {
          [provider]: new MockLLMProvider(provider, { structured }),
        },
      },
    });
  }

  it('(a) GET /pulls/:id/brief returns 404 when no row', async () => {
    const app = await appWith(BRIEF_LLM_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const res = await app.inject({
      method: 'GET',
      url: `/pulls/${pr.id}/brief`,
    });

    expect(res.statusCode).toBe(404);
    await app.close();
  });

  it('(b) POST /pulls/:id/brief returns 200 and DB row is present', async () => {
    const app = await appWith(BRIEF_LLM_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/brief`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as PrBriefRecord;
    expect(body.pr_id).toBe(pr.id);
    expect(body.summary).toBeTruthy();
    expect(typeof body.created_at).toBe('string');

    // Verify row in DB
    const rows = await pg.handle.db
      .select()
      .from(t.prBrief)
      .where(eq(t.prBrief.prId, pr.id));
    expect(rows).toHaveLength(1);

    await app.close();
  });

  it('(c) GET /pulls/:id/brief returns 200 with correct shape after seeding', async () => {
    const app = await appWith(BRIEF_LLM_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    // First generate the brief
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/brief` });

    // Then fetch it
    const res = await app.inject({
      method: 'GET',
      url: `/pulls/${pr.id}/brief`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as PrBriefRecord;
    expect(body.pr_id).toBe(pr.id);
    expect(typeof body.summary).toBe('string');
    expect(Array.isArray(body.risk_areas)).toBe(true);
    expect(Array.isArray(body.review_focus)).toBe(true);

    await app.close();
  });

  it('(d) POST /pulls/:id/brief with failing LLM returns 503', async () => {
    // Use a fixture that will cause MockLLMProvider to throw (fixture fails schema)
    const app = await appWith(FAILING_LLM_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/brief`,
    });

    expect(res.statusCode).toBe(503);
    const body = res.json();
    expect(body.error?.code).toBe('extraction_failed');

    await app.close();
  });

  it('(e) GET /pulls/:id/brief returns 404 for non-existent PR', async () => {
    const app = await appWith(BRIEF_LLM_FIXTURE);

    const res = await app.inject({
      method: 'GET',
      url: '/pulls/00000000-0000-0000-0000-000000000000/brief',
    });

    expect(res.statusCode).toBe(404);
    await app.close();
  });
});
