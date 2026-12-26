import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { ProjectContextRepository } from '../src/modules/project-context/repository.js';
import { AgentContextRepository } from '../src/modules/project-context/agent-context.repo.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  console.warn('[project-context-routes] Docker not available — skipping integration tests.');
}

d('GET /context/files', () => {
  let pg: PgFixture;
  let tempDir: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devdigest-ctx-routes-'));
    const specsDir = path.join(tempDir, '.devdigest', 'specs');
    await fs.mkdir(specsDir, { recursive: true });
    await fs.writeFile(path.join(specsDir, 'api.md'), '# API spec');

    // Set the clone path in the repos table so routes can resolve the clone root.
    const [repo] = await pg.handle.db.select({ id: t.repos.id }).from(t.repos);
    if (repo) {
      await pg.handle.db
        .update(t.repos)
        .set({ clonePath: tempDir })
        .where(eq(t.repos.id, repo.id));
    }
  });

  afterAll(async () => {
    await pg?.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  }

  it('GET /context/files returns scanned .md file rows', async () => {
    const app = await makeApp();
    const res = await app.inject({ method: 'GET', url: '/context/files' });
    expect(res.statusCode).toBe(200);
    const docs = res.json() as Array<{ path: string; name: string }>;
    expect(docs.some((d) => d.path.includes('api.md'))).toBe(true);
    await app.close();
  });

  it('PUT /context/files/:path with new content overwrites disk', async () => {
    const app = await makeApp();
    const filePath = '.devdigest/specs/api.md';
    const newContent = '# Updated API spec';

    // First register the file (it should already be there from scanAndSync).
    const putRes = await app.inject({
      method: 'PUT',
      url: `/context/files/${encodeURIComponent(filePath)}`,
      payload: { content: newContent },
    });
    expect(putRes.statusCode).toBe(200);

    // Verify the file on disk was updated.
    const diskContent = await fs.readFile(path.join(tempDir, filePath), 'utf-8');
    expect(diskContent).toBe(newContent);
    await app.close();
  });

  it('PUT /context/files/../etc/passwd returns 400 (path traversal)', async () => {
    const app = await makeApp();
    const res = await app.inject({
      method: 'PUT',
      url: `/context/files/${encodeURIComponent('../etc/passwd')}`,
      payload: { content: 'evil' },
    });
    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it('GET /context/files/:path/usage returns agent_count after seeding two links', async () => {
    // Seed a doc and attach it to two agents (we'll create a second one).
    const contextRepo = new ProjectContextRepository(pg.handle.db);
    const agentContextRepo = new AgentContextRepository(pg.handle.db);
    const [ws] = await pg.handle.db.select({ id: t.workspaces.id }).from(t.workspaces);
    const workspaceId = ws!.id;

    // Create a file and register it.
    const manualFile = path.join(tempDir, 'usage-test.md');
    await fs.writeFile(manualFile, '# Usage test');
    const doc = await contextRepo.addManualDoc(workspaceId, 'usage-test.md', tempDir);

    // Attach to 2 agents.
    const agents = await pg.handle.db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId));

    // We may only have 1 or 2 seeded agents; just attach to whatever is available.
    for (const agent of agents.slice(0, 2)) {
      await agentContextRepo.attach(agent.id, doc.id, 0);
    }

    const app = await makeApp();
    const res = await app.inject({
      method: 'GET',
      url: `/context/files/${encodeURIComponent('usage-test.md')}/usage`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { agent_count: number };
    expect(body.agent_count).toBeGreaterThanOrEqual(1);
    await app.close();
  });

  it('GET /context/index-status returns files_count, chunks_count, last_indexed_at', async () => {
    const app = await makeApp();
    const res = await app.inject({ method: 'GET', url: '/context/index-status' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { files_count: number; chunks_count: number; last_indexed_at: string | null };
    expect(typeof body.files_count).toBe('number');
    expect(typeof body.chunks_count).toBe('number');
    // last_indexed_at may be null if no repo has been indexed.
    expect(body.last_indexed_at === null || typeof body.last_indexed_at === 'string').toBe(true);
    await app.close();
  });
});

d('POST /agents/:id/context (limit enforcement)', () => {
  let pg: PgFixture;
  let tempDir: string;
  let workspaceId: string;
  let agentId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devdigest-ctx-limit-'));

    const [ws] = await pg.handle.db.select({ id: t.workspaces.id }).from(t.workspaces);
    workspaceId = ws!.id;
    const [ag] = await pg.handle.db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId));
    agentId = ag!.id;

    // Set clone path.
    const [repo] = await pg.handle.db.select({ id: t.repos.id }).from(t.repos);
    if (repo) {
      await pg.handle.db
        .update(t.repos)
        .set({ clonePath: tempDir })
        .where(eq(t.repos.id, repo.id));
    }
  });

  afterAll(async () => {
    await pg?.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  }

  it('POST /agents/:id/context with 21st doc returns 422 context_limit_exceeded', async () => {
    const app = await makeApp();
    const contextRepo = new ProjectContextRepository(pg.handle.db);
    const agentContextRepo = new AgentContextRepository(pg.handle.db);

    // Clear existing links.
    await pg.handle.db.delete(t.agentContext).where(eq(t.agentContext.agentId, agentId));

    // Seed and attach 20 docs directly (bypass the route for speed).
    for (let i = 0; i < 20; i++) {
      const fp = `specs/limit-route-${i}.md`;
      const absPath = path.join(tempDir, fp);
      await fs.mkdir(path.dirname(absPath), { recursive: true });
      await fs.writeFile(absPath, `# Limit ${i}`);
      const doc = await contextRepo.addManualDoc(workspaceId, fp, tempDir);
      await agentContextRepo.attach(agentId, doc.id, i);
    }

    // Now try to attach a 21st via the route.
    const fp21 = 'specs/limit-route-21.md';
    const absPath21 = path.join(tempDir, fp21);
    await fs.writeFile(absPath21, '# Limit 21');
    const doc21 = await contextRepo.addManualDoc(workspaceId, fp21, tempDir);

    const res = await app.inject({
      method: 'POST',
      url: `/agents/${agentId}/context`,
      payload: { doc_id: doc21.id },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error?.code).toBe('context_limit_exceeded');
    await app.close();
  });

  it('PUT /agents/:id/context/reorder updates order in DB', async () => {
    const app = await makeApp();
    const contextRepo = new ProjectContextRepository(pg.handle.db);
    const agentContextRepo = new AgentContextRepository(pg.handle.db);

    // Clear and set up 2 docs.
    await pg.handle.db.delete(t.agentContext).where(eq(t.agentContext.agentId, agentId));

    const docA = await contextRepo.addManualDoc(workspaceId, 'specs/reorder-route-a.md', tempDir);
    const docB = await contextRepo.addManualDoc(workspaceId, 'specs/reorder-route-b.md', tempDir);
    await fs.writeFile(path.join(tempDir, 'specs/reorder-route-a.md'), '# A');
    await fs.writeFile(path.join(tempDir, 'specs/reorder-route-b.md'), '# B');
    await agentContextRepo.attach(agentId, docA.id, 0);
    await agentContextRepo.attach(agentId, docB.id, 1);

    // Reverse order via the route.
    const res = await app.inject({
      method: 'PUT',
      url: `/agents/${agentId}/context/reorder`,
      payload: { doc_ids: [docB.id, docA.id] },
    });
    expect(res.statusCode).toBe(200);
    const linked = res.json() as Array<{ id: string; order: number }>;
    const a = linked.find((l) => l.id === docA.id);
    const b = linked.find((l) => l.id === docB.id);
    expect(b!.order).toBeLessThan(a!.order);
    await app.close();
  });

  it('DELETE /agents/:id/context/:docId removes the link', async () => {
    const app = await makeApp();
    const contextRepo = new ProjectContextRepository(pg.handle.db);
    const agentContextRepo = new AgentContextRepository(pg.handle.db);

    await pg.handle.db.delete(t.agentContext).where(eq(t.agentContext.agentId, agentId));

    const doc = await contextRepo.addManualDoc(workspaceId, 'specs/delete-me.md', tempDir);
    await fs.writeFile(path.join(tempDir, 'specs/delete-me.md'), '# Delete me');
    await agentContextRepo.attach(agentId, doc.id, 0);

    const res = await app.inject({
      method: 'DELETE',
      url: `/agents/${agentId}/context/${doc.id}`,
    });
    expect(res.statusCode).toBe(200);

    const remaining = await agentContextRepo.listForAgent(agentId);
    expect(remaining.some((l) => l.id === doc.id)).toBe(false);
    await app.close();
  });
});
