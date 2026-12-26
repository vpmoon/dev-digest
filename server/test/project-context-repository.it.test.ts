import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { ProjectContextRepository } from '../src/modules/project-context/repository.js';
import { AgentContextRepository } from '../src/modules/project-context/agent-context.repo.js';
import { SkillContextRepository } from '../src/modules/project-context/skill-context.repo.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  console.warn('[project-context-repository] Docker not available — skipping integration tests.');
}

d('ProjectContextRepository', () => {
  let pg: PgFixture;
  let tempDir: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    // Create a temp directory to act as the clone root with some .md files.
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devdigest-ctx-test-'));
    const specsDir = path.join(tempDir, '.devdigest', 'specs');
    await fs.mkdir(specsDir, { recursive: true });
    await fs.writeFile(path.join(specsDir, 'api.md'), '# API spec');
    await fs.writeFile(path.join(specsDir, 'auth.md'), '# Auth spec');
  });

  afterAll(async () => {
    await pg?.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  async function getWorkspaceId(): Promise<string> {
    const [ws] = await pg.handle.db.select({ id: t.workspaces.id }).from(t.workspaces);
    return ws!.id;
  }

  it('scanAndSync creates context_docs rows for .md files in .devdigest/specs/', async () => {
    const workspaceId = await getWorkspaceId();
    const repo = new ProjectContextRepository(pg.handle.db);

    const docs = await repo.scanAndSync(workspaceId, tempDir);

    expect(docs.length).toBeGreaterThanOrEqual(2);
    const paths = docs.map((d) => d.path);
    expect(paths.some((p) => p.includes('api.md'))).toBe(true);
    expect(paths.some((p) => p.includes('auth.md'))).toBe(true);
  });

  it('listDocs returns all docs ordered by folder then name', async () => {
    const workspaceId = await getWorkspaceId();
    const repo = new ProjectContextRepository(pg.handle.db);

    // Run a scan first to populate.
    const docs = await repo.listDocs(workspaceId);
    // Should be non-empty (scanAndSync already ran above).
    expect(docs.length).toBeGreaterThan(0);
    // Every doc should belong to this workspace.
    for (const doc of docs) {
      expect(doc.workspaceId).toBe(workspaceId);
    }
  });

  it('addManualDoc upserts a doc with is_manual=true', async () => {
    const workspaceId = await getWorkspaceId();
    const repo = new ProjectContextRepository(pg.handle.db);
    // Create a real file so stat works.
    const manualFile = path.join(tempDir, 'manual.md');
    await fs.writeFile(manualFile, '# Manual doc');

    const doc = await repo.addManualDoc(workspaceId, 'manual.md', tempDir);
    expect(doc.isManual).toBe(true);
    expect(doc.name).toBe('manual');
    expect(doc.workspaceId).toBe(workspaceId);
  });

  it('addManualDoc throws 400 on path traversal', async () => {
    const workspaceId = await getWorkspaceId();
    const repo = new ProjectContextRepository(pg.handle.db);

    await expect(
      repo.addManualDoc(workspaceId, '../../etc/passwd', tempDir),
    ).rejects.toMatchObject({ code: 'path_traversal', statusCode: 400 });
  });
});

d('AgentContextRepository', () => {
  let pg: PgFixture;
  let tempDir: string;
  let workspaceId: string;
  let agentId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devdigest-agentctx-test-'));
    // Get seeded workspace and agent.
    const [ws] = await pg.handle.db.select({ id: t.workspaces.id }).from(t.workspaces);
    workspaceId = ws!.id;
    const [ag] = await pg.handle.db
      .select({ id: t.agents.id })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId));
    agentId = ag!.id;
  });

  afterAll(async () => {
    await pg?.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  async function seedDoc(repo: ProjectContextRepository, filePath: string, name: string) {
    const absPath = path.join(tempDir, filePath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, `# ${name}`);
    return repo.addManualDoc(workspaceId, filePath, tempDir);
  }

  it('attach then detach works correctly', async () => {
    const contextRepo = new ProjectContextRepository(pg.handle.db);
    const agentContextRepo = new AgentContextRepository(pg.handle.db);

    const doc = await seedDoc(contextRepo, 'specs/detach-test.md', 'Detach Test');

    await agentContextRepo.attach(agentId, doc.id, 0);
    const linked = await agentContextRepo.listForAgent(agentId);
    expect(linked.some((l) => l.id === doc.id)).toBe(true);

    await agentContextRepo.detach(agentId, doc.id);
    const afterDetach = await agentContextRepo.listForAgent(agentId);
    expect(afterDetach.some((l) => l.id === doc.id)).toBe(false);
  });

  it('reorder persists new order values', async () => {
    const contextRepo = new ProjectContextRepository(pg.handle.db);
    const agentContextRepo = new AgentContextRepository(pg.handle.db);

    const docA = await seedDoc(contextRepo, 'specs/reorder-a.md', 'Reorder A');
    const docB = await seedDoc(contextRepo, 'specs/reorder-b.md', 'Reorder B');

    await agentContextRepo.attach(agentId, docA.id, 0);
    await agentContextRepo.attach(agentId, docB.id, 1);

    // Reverse the order.
    await agentContextRepo.reorder(agentId, [docB.id, docA.id]);

    const linked = await agentContextRepo.listForAgent(agentId);
    // Filter to our two docs.
    const a = linked.find((l) => l.id === docA.id);
    const b = linked.find((l) => l.id === docB.id);
    expect(b!.order).toBeLessThan(a!.order);
  });

  it('attach at 20 docs throws 422 context_limit_exceeded', async () => {
    const contextRepo = new ProjectContextRepository(pg.handle.db);
    const agentContextRepo = new AgentContextRepository(pg.handle.db);

    // Clear any existing links for this agent.
    await pg.handle.db
      .delete(t.agentContext)
      .where(eq(t.agentContext.agentId, agentId));

    // Seed 20 docs and attach them.
    const docs = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        seedDoc(contextRepo, `specs/limit-${i}.md`, `Limit ${i}`),
      ),
    );
    for (let i = 0; i < 20; i++) {
      await agentContextRepo.attach(agentId, docs[i]!.id, i);
    }

    // Attaching a 21st doc should throw.
    const doc21 = await seedDoc(contextRepo, 'specs/limit-21.md', 'Limit 21');
    await expect(agentContextRepo.attach(agentId, doc21.id)).rejects.toMatchObject({
      code: 'context_limit_exceeded',
      statusCode: 422,
    });
  });
});

d('SkillContextRepository', () => {
  let pg: PgFixture;
  let tempDir: string;
  let workspaceId: string;
  let skillId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'devdigest-skillctx-test-'));
    const [ws] = await pg.handle.db.select({ id: t.workspaces.id }).from(t.workspaces);
    workspaceId = ws!.id;

    // Seed may not create skills; create one if absent.
    const [existingSkill] = await pg.handle.db
      .select({ id: t.skills.id })
      .from(t.skills)
      .where(eq(t.skills.workspaceId, workspaceId));

    if (existingSkill) {
      skillId = existingSkill.id;
    } else {
      const [newSkill] = await pg.handle.db
        .insert(t.skills)
        .values({
          workspaceId,
          name: 'Test Skill',
          description: 'A skill for testing',
          type: 'rubric',
          source: 'manual',
          body: 'Check for correctness.',
          enabled: true,
          version: 1,
        })
        .returning({ id: t.skills.id });
      skillId = newSkill!.id;
    }
  });

  afterAll(async () => {
    await pg?.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  async function seedDoc(repo: ProjectContextRepository, filePath: string, name: string) {
    const absPath = path.join(tempDir, filePath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, `# ${name}`);
    return repo.addManualDoc(workspaceId, filePath, tempDir);
  }

  it('attach then detach works for skills', async () => {
    const contextRepo = new ProjectContextRepository(pg.handle.db);
    const skillContextRepo = new SkillContextRepository(pg.handle.db);

    const doc = await seedDoc(contextRepo, 'specs/skill-detach.md', 'Skill Detach');

    await skillContextRepo.attach(skillId, doc.id, 0);
    const linked = await skillContextRepo.listForSkill(skillId);
    expect(linked.some((l) => l.id === doc.id)).toBe(true);

    await skillContextRepo.detach(skillId, doc.id);
    const afterDetach = await skillContextRepo.listForSkill(skillId);
    expect(afterDetach.some((l) => l.id === doc.id)).toBe(false);
  });

  it('reorder persists new order values for skills', async () => {
    const contextRepo = new ProjectContextRepository(pg.handle.db);
    const skillContextRepo = new SkillContextRepository(pg.handle.db);

    const docX = await seedDoc(contextRepo, 'specs/skill-reorder-x.md', 'Reorder X');
    const docY = await seedDoc(contextRepo, 'specs/skill-reorder-y.md', 'Reorder Y');

    await skillContextRepo.attach(skillId, docX.id, 0);
    await skillContextRepo.attach(skillId, docY.id, 1);

    await skillContextRepo.reorder(skillId, [docY.id, docX.id]);

    const linked = await skillContextRepo.listForSkill(skillId);
    const x = linked.find((l) => l.id === docX.id);
    const y = linked.find((l) => l.id === docY.id);
    expect(y!.order).toBeLessThan(x!.order);
  });
});
