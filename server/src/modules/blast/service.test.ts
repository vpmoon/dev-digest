import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BlastService } from './service.js';
import { NotFoundError } from '../../platform/errors.js';
import type { Container } from '../../platform/container.js';
import type { BlastResult } from '../repo-intel/types.js';

// --- Minimal BlastResult fixture -------------------------------------------

function makeBlastResult(overrides: Partial<BlastResult> = {}): BlastResult {
  return {
    changedSymbols: [{ name: 'doWork', file: 'src/work.ts', kind: 'function' }],
    callers: [
      { file: 'src/caller.ts', symbol: 'callerFn', viaSymbol: 'doWork', line: 5, rank: 1 },
    ],
    impactedEndpoints: ['GET /api/work'],
    factsByFile: {
      'src/caller.ts': { endpoints: ['GET /api/work'], crons: [] },
    },
    ...overrides,
  };
}

// --- Container mock factory --------------------------------------------------

type DbSelect = ReturnType<Container['db']['select']>;

function makeContainer(opts: {
  pr?: Record<string, unknown> | null;
  files?: { path: string }[];
  blastResult?: BlastResult;
}): Container {
  const { pr = null, files = [], blastResult = makeBlastResult() } = opts;

  // Build a chainable mock for db.select()
  const makeMockChain = (rows: unknown[]) => ({
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue(rows),
  });

  const dbSelectMock = vi
    .fn()
    .mockReturnValueOnce(makeMockChain(pr ? [pr] : []))   // first select: pullRequests
    .mockReturnValueOnce(makeMockChain(files));            // second select: prFiles

  const container = {
    db: {
      select: dbSelectMock,
    },
    repoIntel: {
      getBlastRadius: vi.fn().mockResolvedValue(blastResult),
    },
  } as unknown as Container;

  return container;
}

// ---------------------------------------------------------------------------

describe('BlastService', () => {
  const workspaceId = 'ws-1';
  const prId = 'pr-1';

  it('(1) throws NotFoundError when PR not found', async () => {
    const container = makeContainer({ pr: null });
    const service = new BlastService(container);

    await expect(service.getBlastRadius(prId, workspaceId)).rejects.toThrow(NotFoundError);
    // repoIntel must NOT be called if PR was not found
    expect(container.repoIntel.getBlastRadius).not.toHaveBeenCalled();
  });

  it('(2) happy path with files returns correctly mapped BlastRadius', async () => {
    const prRow = { id: prId, workspaceId, repoId: 'repo-1' };
    const container = makeContainer({
      pr: prRow,
      files: [{ path: 'src/work.ts' }, { path: 'src/helper.ts' }],
      blastResult: makeBlastResult(),
    });

    const service = new BlastService(container);
    const result = await service.getBlastRadius(prId, workspaceId);

    // repoIntel was called with correct args
    expect(container.repoIntel.getBlastRadius).toHaveBeenCalledWith('repo-1', [
      'src/work.ts',
      'src/helper.ts',
    ]);

    // Result shape is a valid BlastRadius
    expect(result.changed_symbols).toBeDefined();
    expect(result.downstream).toBeDefined();
    expect(typeof result.summary).toBe('string');
    expect(result.downstream[0]!.callers[0]!.name).toBe('callerFn');
  });

  it('(3) PR with zero files calls getBlastRadius with empty array and returns degraded result', async () => {
    const prRow = { id: prId, workspaceId, repoId: 'repo-2' };
    const degradedBlast = makeBlastResult({
      changedSymbols: [],
      callers: [],
      impactedEndpoints: [],
      factsByFile: {},
      degraded: true,
      reason: 'no_data',
    });

    const container = makeContainer({
      pr: prRow,
      files: [],
      blastResult: degradedBlast,
    });

    const service = new BlastService(container);
    const result = await service.getBlastRadius(prId, workspaceId);

    expect(container.repoIntel.getBlastRadius).toHaveBeenCalledWith('repo-2', []);
    expect(result.degraded).toBe(true);
    expect(result.degraded_reason).toBe('no_data');
    expect(result.downstream).toEqual([]);
  });
});
