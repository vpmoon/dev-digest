import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff. Composed into PrBrief.
 */

// ---- Intent ----
export const IntentConfidence = z.enum(['high', 'medium', 'low']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

export const Intent = z.object({
  summary: z.string(),                                              // RENAMED from `intent` per REQ (v2)
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
  // --- v2 scope-filter glob patterns ---
  in_scope_paths: z.array(z.string()).optional(),                   // glob patterns; used by scope filter
  out_of_scope_paths: z.array(z.string()).optional(),               // glob patterns; used by scope filter
  // --- observability fields (all optional — backward-compatible with existing callers) ---
  change_type: z.string().optional(),
  acceptance_criteria: z.array(z.string()).optional(),
  confidence: IntentConfidence.optional(),
  confidence_reasoning: z.string().optional(),
  sparse: z.boolean().optional(),
});
export type Intent = z.infer<typeof Intent>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
  degraded: z.boolean().optional(),
  degraded_reason: z.string().optional(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
});
export type PrHistory = z.infer<typeof PrHistory>;

// ---- Smart Diff ----
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- Composed PR Brief (pr_brief.json) ----
export const PrBrief = z.object({
  intent: Intent,
  blast: BlastRadius,
  risks: Risks,
  history: PrHistory,
});
export type PrBrief = z.infer<typeof PrBrief>;

// ---- PR Brief LLM Output + Record (AI-generated brief) ----

/** Lenient raw risk — `file_refs` is optional so LLM omissions don't cause total failure. */
export const RawRisk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()).optional(),
});
export type RawRisk = z.infer<typeof RawRisk>;

/** Lenient raw review-focus item — `file` and `line` are optional for the same reason. */
export const RawReviewFocusItem = z.object({
  file: z.string().optional(),
  line: z.number().int().optional(),
  reason: z.string(),
});
export type RawReviewFocusItem = z.infer<typeof RawReviewFocusItem>;

/** Lenient schema — used for parsing the raw LLM response. */
export const PrBriefLlmOutput = z.object({
  summary: z.string(),
  risk_areas: z.array(RawRisk),
  review_focus: z.array(RawReviewFocusItem),
});
export type PrBriefLlmOutput = z.infer<typeof PrBriefLlmOutput>;

/** Strict Risk — requires at least one file ref. */
export const StrictRisk = Risk.extend({
  file_refs: z.array(z.string()).min(1),
});
export type StrictRisk = z.infer<typeof StrictRisk>;

/** Strict ReviewFocusItem — requires file and line. */
export const ReviewFocusItem = z.object({
  file: z.string().min(1),
  line: z.number().int(),
  reason: z.string(),
});
export type ReviewFocusItem = z.infer<typeof ReviewFocusItem>;

/** Strict persisted record — returned by both GET and POST. */
export const PrBriefRecord = z.object({
  pr_id: z.string(),
  summary: z.string(),
  risk_areas: z.array(StrictRisk),
  review_focus: z.array(ReviewFocusItem),
  model: z.string(),
  created_at: z.string(),
  missing: z.array(z.string()).optional(),
});
export type PrBriefRecord = z.infer<typeof PrBriefRecord>;
