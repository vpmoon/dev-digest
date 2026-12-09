import { describe, it, expect, vi } from 'vitest';
import { RepoIntelRepository } from './repository.js';
import type { Db } from '../../db/client.js';

// ---------------------------------------------------------------------------
// Minimal mock Db builder.
// ---------------------------------------------------------------------------

function makeDbMock(overrides: {
  symbols?: unknown[];
  fileRank?: unknown[];
  fileEdges?: unknown[];
  fileFacts?: { cnt: number }[];
}): Db {
  // We mock the fluent builder chain: select().from().where() → promise of rows.
  // Each table query needs its own builder that resolves to the right fixture.

  const makeBuilder = (rows: unknown[]) => {
    const builder: Record<string, unknown> = {};
    // All chain methods return `builder` so callers can chain freely.
    const chain = () => builder;
    builder.from = chain;
    builder.where = () => Promise.resolve(rows);
    return builder;
  };

  let callIndex = 0;
  const fixtures: unknown[][] = [
    overrides.symbols ?? [],
    overrides.fileRank ?? [],
    overrides.fileEdges ?? [],
    overrides.fileFacts ?? [{ cnt: 0 }],
  ];

  const db = {
    select: (_projection?: unknown) => {
      const rows = fixtures[callIndex % fixtures.length] ?? [];
      callIndex += 1;
      return makeBuilder(rows);
    },
  } as unknown as Db;

  return db;
}

describe('RepoIntelRepository.getConventionsSummaryRows', () => {
  it('returns empty containers when all tables return empty arrays', async () => {
    // The fileFacts count query returns cnt=0 when no rows match.
    const db = makeDbMock({
      symbols: [],
      fileRank: [],
      fileEdges: [],
      fileFacts: [{ cnt: 0 }],
    });
    const repo = new RepoIntelRepository(db);
    const result = await repo.getConventionsSummaryRows('repo-1');

    expect(result.symbols).toEqual([]);
    expect(result.filePaths).toEqual([]);
    expect(result.endpointCount).toBe(0);
  });

  it('returns symbols and file paths from fileRank when present', async () => {
    const db = makeDbMock({
      symbols: [{ path: 'src/foo.ts', name: 'foo', kind: 'function', line: 1, endLine: 10, exported: true, signature: 'foo()' }],
      fileRank: [{ filePath: 'src/foo.ts' }, { filePath: 'src/bar.ts' }],
      fileEdges: [],
      fileFacts: [{ cnt: 2 }],
    });
    const repo = new RepoIntelRepository(db);
    const result = await repo.getConventionsSummaryRows('repo-1');

    expect(result.symbols).toHaveLength(1);
    expect(result.symbols[0]!.name).toBe('foo');
    expect(result.filePaths).toEqual(['src/foo.ts', 'src/bar.ts']);
    expect(result.endpointCount).toBe(2);
  });

  it('falls back to fileEdges paths when fileRank is empty', async () => {
    const db = makeDbMock({
      symbols: [],
      fileRank: [],
      fileEdges: [{ fromFile: 'src/a.ts', toFile: 'src/b.ts' }],
      fileFacts: [{ cnt: 0 }],
    });
    const repo = new RepoIntelRepository(db);
    const result = await repo.getConventionsSummaryRows('repo-1');

    expect(result.filePaths).toContain('src/a.ts');
    expect(result.filePaths).toContain('src/b.ts');
    expect(result.endpointCount).toBe(0);
  });
});
