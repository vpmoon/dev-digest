/**
 * Pure mapper: BlastResult (repo-intel facade) → BlastRadius (shared contract DTO).
 *
 * No I/O. No imports from adapters, DB, or repo-intel service internals.
 * Zero side effects — safe to test without any container or mocks.
 */

import type { BlastRadius, DownstreamImpact } from '@devdigest/shared';
import type { BlastResult } from '../repo-intel/types.js';
import { MAX_CALLERS_PER_SYMBOL } from '../repo-intel/constants.js';

export { MAX_CALLERS_PER_SYMBOL };

/**
 * Map a `BlastResult` from `container.repoIntel.getBlastRadius()` into the
 * `BlastRadius` DTO that the route serialises and the client consumes.
 *
 * Grouping strategy:
 *   - `result.callers` is grouped by `viaSymbol` → one `DownstreamImpact` per unique symbol.
 *   - Each group is capped at `MAX_CALLERS_PER_SYMBOL` entries (already capped by
 *     the facade, but we enforce again so the mapper is self-contained).
 *   - `endpoints_affected` and `crons_affected` are collected from
 *     `result.factsByFile[callerFile]` for every caller file in the group,
 *     then de-duplicated.
 */
export function mapBlastResult(result: BlastResult): BlastRadius {
  const factsByFile = result.factsByFile ?? {};

  // Group callers by viaSymbol
  const groups = new Map<string, typeof result.callers>();
  for (const caller of result.callers) {
    const existing = groups.get(caller.viaSymbol);
    if (existing) {
      existing.push(caller);
    } else {
      groups.set(caller.viaSymbol, [caller]);
    }
  }

  const downstream: DownstreamImpact[] = [];
  let totalCallers = 0;
  let totalEndpoints = 0;
  let totalCrons = 0;
  const seenEndpoints = new Set<string>();
  const seenCrons = new Set<string>();

  // Build a lookup: symbol name → declaring file path (from changedSymbols)
  const declaringFileBySymbol = new Map<string, string>();
  for (const s of result.changedSymbols) {
    declaringFileBySymbol.set(s.name, s.file);
  }

  for (const [symbol, callers] of groups) {
    const cappedCallers = callers.slice(0, MAX_CALLERS_PER_SYMBOL);

    // Collect endpoints and crons from factsByFile.
    // Check both the caller files and the declaring file (e.g. a hook that
    // calls fetch — the endpoint data lives on the hook file, not its callers).
    const groupEndpoints: string[] = [];
    const groupCrons: string[] = [];
    const seenInGroup = new Set<string>();
    const seenCronsInGroup = new Set<string>();

    const filesToScan = [
      ...cappedCallers.map((c) => c.file),
      declaringFileBySymbol.get(symbol),
    ].filter((f): f is string => !!f);

    for (const file of filesToScan) {
      const facts = factsByFile[file];
      if (facts) {
        for (const ep of facts.endpoints) {
          if (!seenInGroup.has(ep)) {
            seenInGroup.add(ep);
            groupEndpoints.push(ep);
          }
        }
        for (const cron of facts.crons) {
          if (!seenCronsInGroup.has(cron)) {
            seenCronsInGroup.add(cron);
            groupCrons.push(cron);
          }
        }
      }
    }

    totalCallers += cappedCallers.length;
    for (const ep of groupEndpoints) {
      if (!seenEndpoints.has(ep)) {
        seenEndpoints.add(ep);
        totalEndpoints++;
      }
    }
    for (const cron of groupCrons) {
      if (!seenCrons.has(cron)) {
        seenCrons.add(cron);
        totalCrons++;
      }
    }

    downstream.push({
      symbol,
      callers: cappedCallers.map((c) => ({
        name: c.symbol,
        file: c.file,
        line: c.line,
      })),
      endpoints_affected: groupEndpoints,
      crons_affected: groupCrons,
    });
  }

  const symbolCount = result.changedSymbols.length;
  let summary = `${symbolCount} symbols · ${totalCallers} callers · ${totalEndpoints} endpoints · ${totalCrons} crons`;
  if (result.degraded && result.reason) {
    summary += ` (degraded: ${result.reason})`;
  } else if (result.degraded) {
    summary += ` (degraded)`;
  }

  return {
    changed_symbols: result.changedSymbols.map((s) => ({
      name: s.name,
      file: s.file,
      kind: s.kind,
    })),
    downstream,
    summary,
    ...(result.degraded
      ? {
          degraded: true,
          degraded_reason: result.reason,
        }
      : {}),
  };
}
