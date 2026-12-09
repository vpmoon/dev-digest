import { describe, it, expect, vi } from 'vitest';
import { RepoIntelService } from './service.js';
import type { Container } from '../../platform/container.js';
import type { RepoBasics } from './repository.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const REPO_BASICS: RepoBasics = {
  id: 'repo-1',
  owner: 'acme',
  name: 'payments',
  defaultBranch: 'main',
  clonePath: '/tmp/payments',
};

function makeContainer(opts: {
  repoIntelEnabled: boolean;
  repoBasics?: RepoBasics | null;
  conventionRows?: {
    symbols: { path: string; name: string; kind: string; line: number | null; endLine: number | null; exported: boolean; signature: string | null }[];
    filePaths: string[];
    endpointCount: number;
  };
}): Container {
  const { repoIntelEnabled, repoBasics = REPO_BASICS, conventionRows } = opts;

  const rows = conventionRows ?? { symbols: [], filePaths: [], endpointCount: 0 };

  // The service constructs its own RepoIntelRepository from container.db.
  // We need to intercept the repo's methods. We use vi.spyOn after constructing
  // the service, but it's easier to supply a mock db so the select queries
  // return empty arrays (the repo methods will return empty results).
  //
  // For getRepoBasics: it uses a select chain → return repo row or empty.
  // For getConventionsSummaryRows: it uses Promise.all with four selects.

  let dbCallIndex = 0;
  const dbResultsByIndex: unknown[][] = [
    // getRepoBasics (1 select chain)
    repoBasics ? [repoBasics] : [],
    // getConventionsSummaryRows (4 select chains)
    rows.symbols,
    rows.filePaths.map((p) => ({ filePath: p })),
    [],  // fileEdges (unused when fileRank non-empty)
    [{ cnt: rows.endpointCount }],
  ];

  const makeChain = (results: unknown[]) => ({
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue(results),
  });

  const dbSelectMock = vi.fn().mockImplementation(() => {
    const result = dbResultsByIndex[dbCallIndex] ?? [];
    dbCallIndex += 1;
    return makeChain(result);
  });

  return {
    config: { repoIntelEnabled },
    db: { select: dbSelectMock },
  } as unknown as Container;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('RepoIntelService.getConventionsSummary', () => {
  it('returns degraded with flag_off when repoIntelEnabled is false', async () => {
    const container = makeContainer({ repoIntelEnabled: false });
    const service = new RepoIntelService(container);

    const result = await service.getConventionsSummary('repo-1');

    expect(result.degraded).toBe(true);
    expect(result.degradedReason).toBe('flag_off');
    expect(result.namingPatterns).toEqual([]);
    expect(result.fileStructurePatterns).toEqual([]);
    expect(result.importPatterns).toEqual([]);
    expect(result.testFilePatterns).toEqual([]);
    expect(result.errorHandlingPatterns).toEqual([]);
  });

  it('returns degraded with no_data when repo does not exist', async () => {
    const container = makeContainer({ repoIntelEnabled: true, repoBasics: null });
    const service = new RepoIntelService(container);

    const result = await service.getConventionsSummary('repo-missing');

    expect(result.degraded).toBe(true);
    expect(result.degradedReason).toBe('no_data');
    expect(result.namingPatterns).toEqual([]);
  });

  it('returns at least one observation per populated category on happy path', async () => {
    const container = makeContainer({
      repoIntelEnabled: true,
      repoBasics: REPO_BASICS,
      conventionRows: {
        symbols: [
          { path: 'src/useAuth.ts', name: 'useAuth', kind: 'function', line: 1, endLine: 5, exported: true, signature: null },
          { path: 'src/UserService.ts', name: 'UserService', kind: 'class', line: 1, endLine: 50, exported: true, signature: null },
          { path: 'src/NotFoundError.ts', name: 'NotFoundError', kind: 'class', line: 1, endLine: 10, exported: true, signature: null },
        ],
        filePaths: [
          'src/useAuth.ts',
          'src/UserService.ts',
          'src/NotFoundError.ts',
          'src/useAuth.test.ts',
          'src/index.ts',
          'src/my-component.tsx',
        ],
        endpointCount: 2,
      },
    });
    const service = new RepoIntelService(container);

    const result = await service.getConventionsSummary('repo-1');

    expect(result.degraded).toBeUndefined();
    expect(result.repoId).toBe('repo-1');
    expect(result.namingPatterns.length).toBeGreaterThan(0);
    expect(result.fileStructurePatterns.length).toBeGreaterThan(0);
    expect(result.importPatterns.length).toBeGreaterThan(0);
    expect(result.testFilePatterns.length).toBeGreaterThan(0);
    expect(result.errorHandlingPatterns.length).toBeGreaterThan(0);
  });
});
