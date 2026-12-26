import { describe, it, expect, vi } from 'vitest';
import { collectContextDocs } from './collect-context-docs.js';
import type { AgentContextRepository } from './agent-context.repo.js';
import type { SkillContextRepository } from './skill-context.repo.js';
import type { ProjectContextService } from './service.js';

/**
 * Unit tests for collectContextDocs helper.
 *
 * Tests:
 * - ENOENT: warning logged, run continues with remaining docs
 * - Deduplication: direct agent doc wins over skill-inherited doc for same path
 * - 2 MB total cap: docs beyond the cap are dropped
 */

function makeRunLog() {
  const logs: string[] = [];
  return {
    info: (msg: string) => logs.push(msg),
    logs,
  };
}

function makeAgentContextRepo(paths: string[]): AgentContextRepository {
  return {
    listPathsForAgent: vi.fn().mockResolvedValue(
      paths.map((p, i) => ({ docId: `doc-${i}`, path: p, order: i })),
    ),
  } as unknown as AgentContextRepository;
}

function makeSkillContextRepo(perSkill: Record<string, string[]>): SkillContextRepository {
  return {
    listPathsForSkill: vi.fn().mockImplementation((skillId: string) =>
      Promise.resolve(
        (perSkill[skillId] ?? []).map((p, i) => ({ docId: `sdoc-${skillId}-${i}`, path: p, order: i })),
      ),
    ),
  } as unknown as SkillContextRepository;
}

function makeContextService(
  returnMap: Record<string, { content: string; charCount: number } | null>,
): ProjectContextService {
  return {
    readFileForRun: vi.fn().mockImplementation((path: string) =>
      Promise.resolve(returnMap[path] ?? null),
    ),
    truncateForInjection: vi.fn().mockImplementation((content: string) => content),
  } as unknown as ProjectContextService;
}

const CLONE_ROOT = '/tmp/repo';

describe('collectContextDocs', () => {
  it('skips missing files and logs a warning, continues with remaining docs', async () => {
    const agentContextRepo = makeAgentContextRepo(['specs/missing.md', 'specs/present.md']);
    const skillContextRepo = makeSkillContextRepo({});
    const contextService = makeContextService({
      'specs/missing.md': null,       // simulates ENOENT
      'specs/present.md': { content: '# Present', charCount: 9 },
    });

    const runLog = makeRunLog();
    const result = await collectContextDocs(
      'agent-1',
      CLONE_ROOT,
      agentContextRepo,
      skillContextRepo,
      contextService,
      [],
      runLog as unknown as Parameters<typeof collectContextDocs>[6],
    );

    // Only the successfully-read file is in the result.
    expect(result.paths).toEqual(['specs/present.md']);
    expect(result.contents).toEqual(['# Present']);

    // A skip log should have been emitted for the missing file.
    expect(runLog.logs.some((m) => m.includes('specs/missing.md') && m.includes('skipped'))).toBe(true);
  });

  it('deduplicates: direct agent doc wins over same path from skill', async () => {
    // Agent has specs/shared.md directly; skill-1 also returns specs/shared.md.
    const agentContextRepo = makeAgentContextRepo(['specs/shared.md', 'specs/agent-only.md']);
    const skillContextRepo = makeSkillContextRepo({
      'skill-1': ['specs/shared.md', 'specs/skill-only.md'],
    });
    const contextService = makeContextService({
      'specs/shared.md': { content: 'shared', charCount: 6 },
      'specs/agent-only.md': { content: 'agent-only', charCount: 10 },
      'specs/skill-only.md': { content: 'skill-only', charCount: 10 },
    });

    const runLog = makeRunLog();
    const result = await collectContextDocs(
      'agent-1',
      CLONE_ROOT,
      agentContextRepo,
      skillContextRepo,
      contextService,
      ['skill-1'],
      runLog as unknown as Parameters<typeof collectContextDocs>[6],
    );

    // specs/shared.md should appear exactly once.
    expect(result.paths.filter((p) => p === 'specs/shared.md')).toHaveLength(1);
    // All three unique paths should be present.
    expect(result.paths).toContain('specs/shared.md');
    expect(result.paths).toContain('specs/agent-only.md');
    expect(result.paths).toContain('specs/skill-only.md');
    expect(result.paths).toHaveLength(3);
  });

  it('applies 2 MB total cap: drops docs beyond the cap', async () => {
    // Three docs: first two together = just under 2 MB, third pushes over.
    const bigContent = 'B'.repeat(1024 * 1024);        // 1 MB per doc
    const agentContextRepo = makeAgentContextRepo(['a.md', 'b.md', 'c.md']);
    const skillContextRepo = makeSkillContextRepo({});
    const contextService = makeContextService({
      'a.md': { content: bigContent, charCount: bigContent.length },
      'b.md': { content: bigContent, charCount: bigContent.length },
      'c.md': { content: 'small', charCount: 5 },
    });

    const runLog = makeRunLog();
    const result = await collectContextDocs(
      'agent-1',
      CLONE_ROOT,
      agentContextRepo,
      skillContextRepo,
      contextService,
      [],
      runLog as unknown as Parameters<typeof collectContextDocs>[6],
    );

    // a.md and b.md together = 2 MB exactly → both included (cap is > 2 MB check).
    // c.md would push over — it should be dropped.
    expect(result.paths).toContain('a.md');
    expect(result.paths).toContain('b.md');
    expect(result.paths).not.toContain('c.md');
  });

  it('returns empty arrays when agent has no attached docs', async () => {
    const agentContextRepo = makeAgentContextRepo([]);
    const skillContextRepo = makeSkillContextRepo({});
    const contextService = makeContextService({});

    const runLog = makeRunLog();
    const result = await collectContextDocs(
      'agent-1',
      CLONE_ROOT,
      agentContextRepo,
      skillContextRepo,
      contextService,
      [],
      runLog as unknown as Parameters<typeof collectContextDocs>[6],
    );

    expect(result.paths).toEqual([]);
    expect(result.contents).toEqual([]);
  });
});
