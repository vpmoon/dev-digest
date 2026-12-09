import { describe, it, expect } from 'vitest';
import { mapBlastResult, MAX_CALLERS_PER_SYMBOL } from './mapper.js';
import type { BlastResult } from '../repo-intel/types.js';

// Minimal valid BlastResult for reuse across tests
function makeResult(overrides: Partial<BlastResult> = {}): BlastResult {
  return {
    changedSymbols: [],
    callers: [],
    impactedEndpoints: [],
    ...overrides,
  };
}

describe('mapBlastResult', () => {
  it('(1) groups callers correctly by viaSymbol', () => {
    const result = makeResult({
      changedSymbols: [{ name: 'doWork', file: 'src/work.ts', kind: 'function' }],
      callers: [
        { file: 'src/a.ts', symbol: 'callerA', viaSymbol: 'doWork', line: 10, rank: 1 },
        { file: 'src/b.ts', symbol: 'callerB', viaSymbol: 'doWork', line: 20, rank: 2 },
        { file: 'src/c.ts', symbol: 'callerC', viaSymbol: 'otherFn', line: 5, rank: 1 },
      ],
    });

    const output = mapBlastResult(result);

    expect(output.downstream).toHaveLength(2);

    const doWorkGroup = output.downstream.find((d) => d.symbol === 'doWork');
    expect(doWorkGroup).toBeDefined();
    expect(doWorkGroup!.callers).toHaveLength(2);
    expect(doWorkGroup!.callers.map((c) => c.name)).toEqual(
      expect.arrayContaining(['callerA', 'callerB']),
    );

    const otherFnGroup = output.downstream.find((d) => d.symbol === 'otherFn');
    expect(otherFnGroup).toBeDefined();
    expect(otherFnGroup!.callers).toHaveLength(1);
    expect(otherFnGroup!.callers[0]!.name).toBe('callerC');
  });

  it('(2) caps per-group callers at MAX_CALLERS_PER_SYMBOL', () => {
    const manyCallers = Array.from({ length: MAX_CALLERS_PER_SYMBOL + 5 }, (_, i) => ({
      file: `src/caller${i}.ts`,
      symbol: `caller${i}`,
      viaSymbol: 'bigFn',
      line: i + 1,
      rank: i,
    }));

    const result = makeResult({
      changedSymbols: [{ name: 'bigFn', file: 'src/big.ts', kind: 'function' }],
      callers: manyCallers,
    });

    const output = mapBlastResult(result);

    expect(output.downstream).toHaveLength(1);
    expect(output.downstream[0]!.callers).toHaveLength(MAX_CALLERS_PER_SYMBOL);
  });

  it('(3) deduplicates endpoints/crons from factsByFile across caller files in the same group', () => {
    const result = makeResult({
      changedSymbols: [{ name: 'fn', file: 'src/fn.ts', kind: 'function' }],
      callers: [
        { file: 'src/routes/a.ts', symbol: 'routeA', viaSymbol: 'fn', line: 1, rank: 1 },
        { file: 'src/routes/b.ts', symbol: 'routeB', viaSymbol: 'fn', line: 2, rank: 1 },
      ],
      factsByFile: {
        'src/routes/a.ts': {
          endpoints: ['GET /api/a', 'POST /api/shared'],
          crons: ['0 * * * *'],
        },
        'src/routes/b.ts': {
          endpoints: ['POST /api/shared', 'DELETE /api/b'], // POST /api/shared is duplicate
          crons: ['0 * * * *', '30 * * * *'], // first cron is duplicate
        },
      },
    });

    const output = mapBlastResult(result);
    const group = output.downstream[0]!;

    // Deduplicated endpoints: 3 unique (GET /api/a, POST /api/shared, DELETE /api/b)
    expect(group.endpoints_affected).toHaveLength(3);
    expect(group.endpoints_affected).toContain('GET /api/a');
    expect(group.endpoints_affected).toContain('POST /api/shared');
    expect(group.endpoints_affected).toContain('DELETE /api/b');

    // Deduplicated crons: 2 unique
    expect(group.crons_affected).toHaveLength(2);
    expect(group.crons_affected).toContain('0 * * * *');
    expect(group.crons_affected).toContain('30 * * * *');
  });

  it('(4) builds summary string correctly for non-degraded and degraded cases', () => {
    const base = makeResult({
      changedSymbols: [
        { name: 'fnA', file: 'src/a.ts', kind: 'function' },
        { name: 'fnB', file: 'src/b.ts', kind: 'function' },
      ],
      callers: [
        { file: 'src/x.ts', symbol: 'callerX', viaSymbol: 'fnA', line: 1, rank: 1 },
        { file: 'src/y.ts', symbol: 'callerY', viaSymbol: 'fnA', line: 2, rank: 1 },
        { file: 'src/z.ts', symbol: 'callerZ', viaSymbol: 'fnB', line: 3, rank: 1 },
      ],
      factsByFile: {
        'src/x.ts': { endpoints: ['GET /ep1'], crons: [] },
        'src/z.ts': { endpoints: [], crons: ['0 * * * *'] },
      },
    });

    const nonDegraded = mapBlastResult(base);
    expect(nonDegraded.summary).toBe('2 symbols · 3 callers · 1 endpoints · 1 crons');
    expect(nonDegraded.degraded).toBeUndefined();
    expect(nonDegraded.degraded_reason).toBeUndefined();

    const degraded = mapBlastResult({
      ...base,
      degraded: true,
      reason: 'index_failed',
    });
    expect(degraded.summary).toBe('2 symbols · 3 callers · 1 endpoints · 1 crons (degraded: index_failed)');
    expect(degraded.degraded).toBe(true);
    expect(degraded.degraded_reason).toBe('index_failed');
  });

  it('(5) empty BlastResult produces downstream: [] and correct zero summary', () => {
    const result = makeResult();

    const output = mapBlastResult(result);

    expect(output.changed_symbols).toEqual([]);
    expect(output.downstream).toEqual([]);
    expect(output.summary).toBe('0 symbols · 0 callers · 0 endpoints · 0 crons');
    expect(output.degraded).toBeUndefined();
  });
});
