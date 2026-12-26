import type { AgentContextRepository } from './agent-context.repo.js';
import type { SkillContextRepository } from './skill-context.repo.js';
import type { ProjectContextService } from './service.js';
import type { RunLogger } from '../../platform/run-logger.js';

/** 2 MB total cap across all injected context documents. */
const MAX_TOTAL_BYTES = 2 * 1024 * 1024;

/**
 * Collect context documents for a run, applying deduplication and caps.
 *
 * Order of precedence (REQ-14, open question #1 resolved):
 *   1. Direct agent attachments (agent_context order asc).
 *   2. For each enabled linked skill (agent_skills order asc):
 *      skill_context docs in skill_context.order asc.
 *
 * Deduplication: first occurrence by path wins (direct agent docs come first).
 *
 * Per-file: 200 KB truncation applied by `readFileForRun`.
 * Total: docs are accumulated in order until the 2 MB cap is hit; docs beyond
 * the cap are dropped (lowest-priority-last → last in the ordered list).
 *
 * Returns `{ paths, contents }` — both arrays are parallel (same index = same doc).
 * Failed/skipped files are excluded from both arrays.
 */
export async function collectContextDocs(
  agentId: string,
  cloneRoot: string,
  agentContextRepo: AgentContextRepository,
  skillContextRepo: SkillContextRepository,
  contextService: ProjectContextService,
  linkedSkillIds: string[],   // skill IDs in agent_skills.order asc (enabled skills only)
  runLog: RunLogger,
): Promise<{ paths: string[]; contents: string[] }> {
  // Step 1: collect ordered (path, source) pairs, deduplicating by path.
  const ordered: Array<{ path: string }> = [];
  const seen = new Set<string>();

  // --- Direct agent context (order asc) ---
  const directDocs = await agentContextRepo.listPathsForAgent(agentId);
  for (const { path } of directDocs) {
    if (seen.has(path)) continue;
    seen.add(path);
    ordered.push({ path });
  }

  // --- Skill-inherited context (skill-link order first, then skill_context.order) ---
  for (const skillId of linkedSkillIds) {
    const skillDocs = await skillContextRepo.listPathsForSkill(skillId);
    for (const { path } of skillDocs) {
      if (seen.has(path)) continue;
      seen.add(path);
      ordered.push({ path });
    }
  }

  if (ordered.length === 0) return { paths: [], contents: [] };

  // Step 2: read each file, applying per-file truncation and total cap.
  const paths: string[] = [];
  const contents: string[] = [];
  let totalBytes = 0;

  for (const { path } of ordered) {
    if (totalBytes >= MAX_TOTAL_BYTES) {
      runLog.info(`context: total cap reached — skipping ${path}`);
      continue;
    }

    const result = await contextService.readFileForRun(path, cloneRoot);

    if (result === null) {
      runLog.info(`context: skipped ${path} (missing or empty)`);
      continue;
    }

    const docBytes = Buffer.byteLength(result.content, 'utf-8');

    if (totalBytes + docBytes > MAX_TOTAL_BYTES) {
      runLog.info(`context: total cap reached — skipping ${path}`);
      continue;
    }

    runLog.info(`context: read ${path} (${result.charCount} chars)`);
    paths.push(path);
    contents.push(result.content);
    totalBytes += docBytes;
  }

  return { paths, contents };
}
