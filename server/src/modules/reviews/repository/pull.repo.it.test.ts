/**
 * Integration tests for upsertBrief / getBrief in pull.repo.ts (S2 / REQ-1,2,5).
 * Requires Docker (testcontainers).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from '../../../../test/helpers/pg.js';
import { seed } from '../../../db/seed.js';
import * as t from '../../../db/schema.js';
import { upsertBrief, getBrief } from './pull.repo.js';
import type { PrBriefRecord } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

function makeBriefRecord(prId: string): PrBriefRecord {
  return {
    pr_id: prId,
    summary: 'This PR adds rate limiting.',
    risk_areas: [
      {
        kind: 'security',
        title: 'Hardcoded secret',
        explanation: 'Live key committed.',
        severity: 'high',
        file_refs: ['src/config.ts'],
      },
    ],
    review_focus: [
      { file: 'src/config.ts', line: 11, reason: 'Stripe key committed in plaintext' },
    ],
    model: 'gpt-4o',
    created_at: new Date().toISOString(),
  };
}

d('pull.repo — upsertBrief / getBrief (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let prId: string;

  beforeAll(async () => {
    pg = await startPg();
    const { workspaceId: wsId } = await seed(pg.handle.db);
    workspaceId = wsId;

    // Insert a repo + PR to satisfy FK constraints
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'brief-test', fullName: 'acme/brief-test' })
      .returning();
    const [pr] = await pg.handle.db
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
      })
      .returning();
    prId = pr!.id;
  });

  afterAll(async () => {
    await pg?.stop();
  });

  it('getBrief returns undefined for unknown prId', async () => {
    const result = await getBrief(pg.handle.db, '00000000-0000-0000-0000-000000000000');
    expect(result).toBeUndefined();
  });

  it('upsertBrief inserts a row; getBrief retrieves it', async () => {
    const record = makeBriefRecord(prId);
    await upsertBrief(pg.handle.db, prId, record);

    const result = await getBrief(pg.handle.db, prId);
    expect(result).toBeDefined();
    expect(result!.pr_id).toBe(prId);
    expect(result!.summary).toBe('This PR adds rate limiting.');
    expect(result!.risk_areas).toHaveLength(1);
    expect(result!.review_focus).toHaveLength(1);
  });

  it('upsertBrief on existing row replaces it (no duplicate)', async () => {
    const updated: PrBriefRecord = {
      ...makeBriefRecord(prId),
      summary: 'Updated summary.',
    };
    await upsertBrief(pg.handle.db, prId, updated);

    // Verify only one row exists
    const rows = await pg.handle.db
      .select()
      .from(t.prBrief)
      .where(eq(t.prBrief.prId, prId));
    expect(rows).toHaveLength(1);

    // And the content was updated
    const result = await getBrief(pg.handle.db, prId);
    expect(result!.summary).toBe('Updated summary.');
  });
});
