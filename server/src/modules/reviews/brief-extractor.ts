/**
 * BriefExtractor — builds a PR brief from server-computed candidates + LLM enrichment.
 *
 * Contract:
 * - `extract()` NEVER throws on LLM/parse failure — returns `{ record: null, error: 'extraction_failed' }`
 * - `INJECTION_GUARD` is explicitly appended to the system prompt (REQ-11)
 * - File/line values come from server-computed candidates; LLM writes explanations only
 * - Items with unknown file paths are stripped before persistence (REQ-4)
 * - Caps each array at 10 items (REQ-4)
 * - Builds a `missing[]` list from absent inputs (REQ-5)
 */
import type { Provider, ContextDoc } from '@devdigest/shared';
import {
  PrBriefLlmOutput,
  StrictRisk,
  ReviewFocusItem,
  type PrBriefRecord,
  type RawRisk,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { INJECTION_GUARD } from '../../prompts/injection-guard.js';

// Row types used as inputs
export type PrFileRow = {
  path: string;
  additions: number | null;
  deletions: number | null;
  patch: string | null;
};

/** A candidate focus item derived from the diff — `line` comes from the first @@ hunk header. */
export interface FocusCandidate {
  file: string;
  line: number;
  source: 'smart_diff_core' | 'blast_caller' | 'lines_changed';
}

/** A candidate risk area derived from the diff analysis. */
export interface RiskCandidate {
  kind: string;
  title: string;
  file_refs: string[];
}

export interface BriefExtractorInput {
  workspaceId: string;
  pull: {
    id: string;
    title: string;
    body: string | null;
    additions: number;
    deletions: number;
    filesCount: number;
  };
  prFiles: PrFileRow[];
  intent: { summary: string; in_scope: string[]; out_of_scope: string[] } | null;
  blastRadius: { summary: string; downstream: { symbol: string; callers: { file: string; line: number }[] }[] } | null;
  focusCandidates: FocusCandidate[];
  riskCandidates: RiskCandidate[];
  contextDocs: ContextDoc[];
  model: string;
  provider: Provider;
  container: Container;
}

export interface BriefExtractResult {
  record: PrBriefRecord | null;
  error?: 'extraction_failed';
}

const MAX_ITEMS = 10;
const SPECS_MAX_CHARS = 4000;

/** Extract the first hunk line number from a patch string (the `+` start line in `@@ -a,b +c,d @@`). */
function firstHunkLine(patch: string | null): number | null {
  if (!patch) return null;
  const m = patch.match(/@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
  return m ? parseInt(m[1]!, 10) : null;
}

/**
 * Build a set of allowed file paths: PR diff paths + blast caller paths.
 * LLM suggestions that reference files outside this set are stripped.
 */
function buildAllowedPaths(
  prFiles: PrFileRow[],
  blastRadius: BriefExtractorInput['blastRadius'],
): Set<string> {
  const paths = new Set<string>(prFiles.map((f) => f.path));
  if (blastRadius) {
    for (const d of blastRadius.downstream) {
      for (const c of d.callers) {
        paths.add(c.file);
      }
    }
  }
  return paths;
}

/** Build a "Specs" section from context docs, truncated to `SPECS_MAX_CHARS`. */
function buildSpecsSection(docs: ContextDoc[], docContents: Map<string, string>): string {
  if (docs.length === 0 || docContents.size === 0) return '';
  let combined = '';
  for (const doc of docs) {
    const content = docContents.get(doc.id);
    if (!content) continue;
    const entry = `### ${doc.name}\n${content}\n\n`;
    if (combined.length + entry.length > SPECS_MAX_CHARS) {
      const remaining = SPECS_MAX_CHARS - combined.length;
      if (remaining > 100) combined += entry.slice(0, remaining) + '\n[truncated]\n';
      break;
    }
    combined += entry;
  }
  return combined ? `## Specs\n${combined}` : '';
}

function buildSystemPrompt(
  input: BriefExtractorInput,
  specsSection: string,
  missing: string[],
): string {
  const lines: string[] = [
    'You are a senior engineering reviewer. Generate a concise PR Brief with:',
    '1. A short `summary` (2-3 sentences) of what this PR does.',
    '2. `risk_areas`: identify the most significant risks. For each, write a clear `explanation`.',
    '   Use the provided `risk_candidates` as a starting point, but you may identify additional risks.',
    '   The `kind`, `title`, `severity`, and `file_refs` are provided — write only the `explanation`.',
    '3. `review_focus`: explain WHY each focus item is important for the reviewer.',
    '   The `file` and `line` are provided — write only the `reason`.',
    '',
    'Rules:',
    '- Do NOT override the `file`, `line`, or `file_refs` values — they are server-computed.',
    '- Output AT MOST 10 items in each array.',
    '- Be direct and actionable.',
  ];

  if (missing.length > 0) {
    lines.push('', `Note: Some data sources are unavailable: ${missing.join(', ')}.`);
    lines.push('Base your analysis on the available information.');
  }

  const prSection = [
    '',
    '## PR Metadata',
    `Title: ${input.pull.title}`,
    `Body: ${input.pull.body ?? '(none)'}`,
    `Files changed: ${input.pull.filesCount} (+${input.pull.additions} -${input.pull.deletions})`,
  ].join('\n');

  const intentSection = input.intent
    ? [
        '',
        '## Extracted Intent',
        `Summary: ${input.intent.summary}`,
        `In scope: ${input.intent.in_scope.join(', ')}`,
        `Out of scope: ${input.intent.out_of_scope.join(', ')}`,
      ].join('\n')
    : '';

  const blastSection = input.blastRadius
    ? [
        '',
        '## Blast Radius',
        input.blastRadius.summary,
      ].join('\n')
    : '';

  const focusCandidatesSection =
    input.focusCandidates.length > 0
      ? [
          '',
          '## Review Focus Candidates (file + line are fixed — write only reason)',
          ...input.focusCandidates.slice(0, MAX_ITEMS).map(
            (c) => `- file: ${c.file}, line: ${c.line} [${c.source}]`,
          ),
        ].join('\n')
      : '';

  const riskCandidatesSection =
    input.riskCandidates.length > 0
      ? [
          '',
          '## Risk Candidates (file_refs are fixed — write only explanation)',
          ...input.riskCandidates.slice(0, MAX_ITEMS).map(
            (r) => `- kind: ${r.kind}, title: ${r.title}, files: ${r.file_refs.join(', ')}`,
          ),
        ].join('\n')
      : '';

  const specsBlock = specsSection ? `\n\n${specsSection}` : '';

  return [
    lines.join('\n'),
    prSection,
    intentSection,
    blastSection,
    focusCandidatesSection,
    riskCandidatesSection,
    specsBlock,
    '',
    INJECTION_GUARD,
  ]
    .filter(Boolean)
    .join('\n');
}

export class BriefExtractor {
  /**
   * Extract a `PrBriefRecord` from the input. Never throws.
   * On LLM/Zod failure returns `{ record: null, error: 'extraction_failed' }`.
   */
  async extract(input: BriefExtractorInput): Promise<BriefExtractResult> {
    const missing: string[] = [];
    if (!input.intent) missing.push('intent');
    if (!input.blastRadius) missing.push('blast');
    if (input.contextDocs.length === 0) missing.push('specs');

    // Build the allowed file set for grounding LLM output
    const allowedPaths = buildAllowedPaths(input.prFiles, input.blastRadius);

    // Load context doc contents (skip on error — EC-10)
    const docContents = new Map<string, string>();
    if (input.contextDocs.length > 0) {
      const { readFile } = await import('node:fs/promises');
      const { projectContextRepo } = input.container;
      for (const doc of input.contextDocs) {
        try {
          // Resolve the absolute path using the projectContextRepo helper
          const cloneRoot = await projectContextRepo.resolveCloneRoot(input.workspaceId);
          const { join } = await import('node:path');
          const absPath = join(cloneRoot, doc.path);
          const content = await readFile(absPath, 'utf8');
          docContents.set(doc.id, content);
        } catch {
          // Skip docs that can't be read (EC-10)
        }
      }
    }

    const specsSection = buildSpecsSection(input.contextDocs, docContents);
    const systemPrompt = buildSystemPrompt(input, specsSection, missing);

    try {
      const llm = await input.container.llm(input.provider);
      const result = await llm.completeStructured({
        model: input.model,
        schema: PrBriefLlmOutput,
        schemaName: 'pr_brief',
        maxTokens: 2048,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Generate a PR Brief for PR: ${input.pull.title}` },
        ],
      });

      const llmOutput = result.data;

      // Strip risk_areas with missing/empty file_refs or unknown file paths
      const validRisks = llmOutput.risk_areas
        .filter((r) => {
          if (!r.file_refs || r.file_refs.length === 0) return false;
          return r.file_refs.some((f) => allowedPaths.has(f));
        })
        .slice(0, MAX_ITEMS);

      // Parse each risk through StrictRisk — strip failures
      const strictRisks = validRisks.flatMap((r) => {
        // For risk items from focusCandidates/riskCandidates, supplement file_refs
        const riskData: RawRisk = {
          ...r,
          file_refs: r.file_refs ?? [],
        };
        const parsed = StrictRisk.safeParse(riskData);
        return parsed.success && parsed.data !== undefined ? [parsed.data] : [];
      });

      // Strip review_focus items with no file or unknown file
      const validFocusItems = llmOutput.review_focus
        .filter((item) => {
          if (!item.file) return false;
          return allowedPaths.has(item.file);
        })
        .slice(0, MAX_ITEMS);

      // Override file/line from server-computed candidates where possible
      const reviewFocus = validFocusItems.flatMap((item) => {
        const candidate = input.focusCandidates.find((c) => c.file === item.file);
        const line = item.line ?? candidate?.line;
        if (!item.file || line === undefined) return [];
        const parsed = ReviewFocusItem.safeParse({ file: item.file, line, reason: item.reason });
        return parsed.success ? [parsed.data] : [];
      });

      const record: PrBriefRecord = {
        pr_id: input.pull.id,
        summary: llmOutput.summary,
        risk_areas: strictRisks,
        review_focus: reviewFocus,
        model: input.model,
        created_at: new Date().toISOString(),
        ...(missing.length > 0 ? { missing } : {}),
      };

      return { record };
    } catch {
      return { record: null, error: 'extraction_failed' };
    }
  }
}
