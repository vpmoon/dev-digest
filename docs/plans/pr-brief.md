# PR Brief

## Goal
Add a "PR Brief" block to the Overview tab that generates a short, structured brief on demand: PR summary, top risk areas, and suggested review focus. The brief is persisted in the existing `pr_brief` table (one row per PR, keyed by `pr_id`) so it survives page reloads. Focus items deep-link into the diff tab.

## Non-goals
- SSE / polling for brief generation — synchronous HTTP only.
- Line-level deep-links within a file (file-level only at this milestone).
- Automatic brief generation on import or review completion.
- Reading spec/plan files from the filesystem — DB-only for Project Context.

## Requirements
- REQ-1: `GET /pulls/:id/brief` returns the latest `PrBriefRecord` or 404.
- REQ-2: `POST /pulls/:id/brief` assembles a prompt from server-computed facts, calls the LLM once via `llm.completeStructured()`, strips invalid items, persists to `pr_brief`, and returns the `PrBriefRecord`.
- REQ-3: The server pre-computes `focus_candidates[]` (file + line from diff hunk headers, ranked by Smart Diff role then blast callers then lines changed) and `risk_candidates[]` (high blast, out-of-scope, new deps); LLM writes only explanations and does not override `file` or `line`.
- REQ-4: `PrBriefLlmOutput` (lenient) and `PrBriefRecord` (strict) are defined in `@devdigest/shared`; items failing the strict schema are stripped server-side before persistence and never cause a 503.
- REQ-5: The `missing` array (listing absent data sources such as `"intent"` or `"blast"`) is persisted in the JSONB blob so the "data unavailable" notice survives page reload.
- REQ-6: Project Context documents attached to the workspace (from DB, not filesystem) are fetched and included as a "Specs" section in the prompt, truncated to 4000 chars combined.
- REQ-7: The PR Brief block renders at all times on the Overview tab; when no brief exists the empty state shows a "Generate Brief" button and "not generated yet" label.
- REQ-8: `risk_areas` render inside the IntentCard below the out-of-scope list when intent data is present; when intent is absent they render as a standalone fallback block.
- REQ-9: `review_focus` renders as a standalone full-width `ReviewFocusBlock` below the Intent + Blast Radius row. Header: "REVIEW FOCUS — READ THESE FIRST" with item count badge. Each item is a link with text `file:line — reason` navigating to `?tab=diff&file=<path>`. Block is not rendered when `review_focus` is empty. DiffTab scrolls to the matching file row on `?file=<path>`.
- REQ-10: Regeneration keeps the existing brief visible during the pending request; replaces it only on success.
- REQ-11: `POST /pulls/:id/brief` is rate-limited to 10 req/min per route; protected by workspace-scoped `getContext`; `INJECTION_GUARD` is appended to the system prompt.

## Contracts

```ts
// server/src/vendor/shared/contracts/brief.ts — ADD after existing exports

export const RawRisk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()).optional(),   // lenient: optional
});
export type RawRisk = z.infer<typeof RawRisk>;

export const RawReviewFocusItem = z.object({
  file: z.string().optional(),   // lenient: optional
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

/** Strict Risk — requires non-empty file_refs. */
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
```

Re-export from `server/src/vendor/shared/index.ts`:
```ts
// add to existing exports in index.ts — brief.ts already exported; no new export line needed
// if PrBriefRecord, PrBriefLlmOutput, ReviewFocusItem, StrictRisk are new named exports
// they will be picked up automatically via `export * from './contracts/brief.js'`
```

## Implementation steps

> If a step contradicts a loaded skill, the implementer MUST stop and report the conflict in its final message. The implementer MUST NOT silently pick one over the other.

### S1 — Add `PrBriefLlmOutput`, `PrBriefRecord`, `ReviewFocusItem`, `StrictRisk` to `@devdigest/shared`
- **Requirement:** REQ-4
- **Depends on:** None
- **File(s):** `server/src/vendor/shared/contracts/brief.ts`
- **Change:** Append `RawRisk`, `RawReviewFocusItem`, `PrBriefLlmOutput`, `StrictRisk`, `ReviewFocusItem`, `PrBriefRecord` after the existing `PrBrief` export. No existing symbols are removed or changed. `index.ts` picks them up automatically via `export * from './contracts/brief.js'`.
- **Skills:** `zod`, `typescript-expert`
- **Tests:** `server/src/vendor/shared/contracts/brief.test.ts` — add: (a) lenient schema accepts `RawRisk` with empty/absent `file_refs` and `RawReviewFocusItem` without `line`; (b) strict `StrictRisk` rejects empty `file_refs`; (c) strict `ReviewFocusItem` rejects absent `file`; (d) `PrBriefRecord` with `missing: ['intent']` passes.
- **Acceptance:** new tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `PrBriefRecord` must NOT reuse the existing `Risk` type for `risk_areas` — it must use `StrictRisk` (non-empty `file_refs`).

---

### S2 — Add `upsertBrief` / `getBrief` to `pull.repo.ts` and `ReviewRepository`
- **Requirement:** REQ-1, REQ-2, REQ-5
- **Depends on:** S1
- **File(s):** `server/src/modules/reviews/repository/pull.repo.ts`, `server/src/modules/reviews/repository.ts`
- **Change:** Add `upsertBrief(db, prId, json)` and `getBrief(db, prId)` to `pull.repo.ts` using an `insert…onConflictDoUpdate` upsert on `t.prBrief` (keyed by `prId`). Add forwarding methods `upsertBrief` / `getBrief` to `ReviewRepository` facade.
- **Skills:** `drizzle-orm-patterns`, `onion-architecture`
- **Tests:** `server/src/modules/reviews/repository/pull.repo.it.test.ts` (new DB-backed test) — seed a PR, upsert a brief, assert row present; upsert again, assert single row (no duplicate); `getBrief` returns `undefined` for unknown `prId`.
- **Acceptance:** `*.it.test.ts` passes AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `getBrief` must NOT return a raw Drizzle row — it must return a typed value whose `json` column is cast via `$type<PrBriefRecord>()` or deserialized at the call site.

---

### S3 — Build `BriefExtractor` class
- **Requirement:** REQ-2, REQ-3, REQ-6, REQ-11
- **Depends on:** S1
- **File(s):** `server/src/modules/reviews/brief-extractor.ts` (new)
- **Change:** New class `BriefExtractor` with method `extract(input: BriefExtractorInput): Promise<BriefExtractResult>`. Accepts: `pull`, `prFiles`, `intent | null`, `blastRadius | null`, `focusCandidates[]`, `riskCandidates[]`, `contextDocs[]`, `model`, `provider`, `container`. Builds a system prompt from a template (or inline string with `INJECTION_GUARD` appended explicitly since this is not routed through `assemblePrompt`). Calls `llm.completeStructured({ schema: PrBriefLlmOutput, schemaName: 'pr_brief' })`. On success: (a) validates with `PrBriefLlmOutput`; (b) strips items whose `file`/`file_refs` are not in the allowed file set (PR files + blast caller files, exact match); (c) caps each array at 10 items; (d) constructs a `PrBriefRecord` from the stripped output plus server-supplied `file`/`line` from candidates. On Zod failure: returns `{ record: null, error: 'extraction_failed' }` — never persists. Builds `missing[]` from absent inputs.
- **Skills:** `fastify-best-practices`, `security`, `typescript-expert`
- **Tests:** `server/src/modules/reviews/brief-extractor.test.ts` (hermetic) — mock `container.llm` to return a preset `PrBriefLlmOutput`; assert: (a) item with unknown path is stripped; (b) item with empty `file_refs` is stripped; (c) blast caller path not in PR diff is kept; (d) `missing` contains `'intent'` when intent is null; (e) `INJECTION_GUARD` present in system prompt sent to LLM; (f) Zod failure returns `{ record: null, error: 'extraction_failed' }`.
- **Acceptance:** all hermetic tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `INJECTION_GUARD` must NOT be omitted from the system prompt — if `BriefExtractor` builds the prompt directly (not via `assemblePrompt`), it must append `INJECTION_GUARD` explicitly (import from `server/src/prompts/`).

---

### S4 — Add `GET /pulls/:id/brief` and `POST /pulls/:id/brief` routes
- **Requirement:** REQ-1, REQ-2, REQ-11
- **Depends on:** S2, S3
- **File(s):** `server/src/modules/reviews/routes.ts`
- **Change:** Add two routes to the existing `reviewsRoutes` plugin. `GET /pulls/:id/brief`: call `service.getBrief(prId)`; return 200 with `PrBriefRecord` or throw `NotFoundError`. `POST /pulls/:id/brief`: rate-limit 10/min; call `service.generateBrief(workspaceId, prId, req.log)`; on `extraction_failed` return 503 with `ApiErrorBody`; on success return 200 with `PrBriefRecord`. Both routes include `schema.response` declarations.
- **Skills:** `fastify-best-practices`, `response-schema`, `security`
- **Tests:** `server/src/modules/reviews/routes.it.test.ts` (DB-backed) — (a) GET 404 when no row; (b) seed row, GET 200 with correct shape; (c) POST with mocked LLM returns 200 and DB row present; (d) POST with mocked LLM Zod failure returns 503; (e) unauthenticated POST returns 401/404.
- **Acceptance:** `*.it.test.ts` passes AND `pnpm -C server typecheck` is clean AND `pnpm -C server lint` is clean.
- **Red-flag check:** Route handler must NOT return a raw DB row — it must return a value that satisfies the declared `response[200]: PrBriefRecord` schema.

---

### S5 — Add `generateBrief` / `getBrief` to `ReviewService`
- **Requirement:** REQ-2, REQ-3, REQ-5, REQ-6
- **Depends on:** S2, S3
- **File(s):** `server/src/modules/reviews/service.ts`
- **Change:** Add `getBrief(prId)` (delegates to `this.repo.getBrief`) and `generateBrief(workspaceId, prId, log)`. `generateBrief`: (1) load pull (NotFoundError if absent); (2) load prFiles, intent (nullable), blast radius (nullable), smart diff data; (3) compute `focusCandidates[]` ranked by Smart Diff role (core first) → blast callers → `additions + deletions`; derive `line` from first `@@` hunk header in `prFiles[i].patch`; (4) compute `riskCandidates[]` from blast downstream (high impact), out-of-scope paths, and new deps detected from patch; (5) load context docs via `ProjectContextRepository.listDocs(workspaceId)` and read file content (skip on error — EC-10), concatenate and truncate to 4000 chars; (6) resolve `resolveFeatureModel(container, workspaceId, 'risk_brief')`; (7) call `BriefExtractor.extract()`; on `extraction_failed` throw `AppError('extraction_failed', ..., 503)`; (8) upsert via `this.repo.upsertBrief(prId, record)`; (9) return record.
- **Skills:** `onion-architecture`, `typescript-expert`
- **Tests:** covered by S4 integration tests.
- **Acceptance:** S4 integration tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `generateBrief` must NOT overwrite an existing brief on a failed extraction — `upsertBrief` is called only after a successful `extract()` call.

---

### S6 — Add `usePrBrief` / `useGenerateBrief` hooks
- **Requirement:** REQ-7, REQ-10
- **Depends on:** S1, S4
- **File(s):** `client/src/lib/hooks/reviews.ts`
- **Change:** Add `usePrBrief(prId)` as a `useQuery` on `GET /pulls/:id/brief` (enabled when `prId` is set; treats 404 as `null` data, not an error). Add `useGenerateBrief(prId)` as a `useMutation` on `POST /pulls/:id/brief`; `onSuccess` calls `qc.setQueryData(['pr-brief', prId], data)` to update cache without a refetch.
- **Skills:** `react-best-practices`, `typescript-expert`
- **Tests:** `client/src/lib/hooks/reviews.test.ts` (or colocated) — mock fetch; assert `usePrBrief` calls GET on mount; GET 404 → data is null, no error; `useGenerateBrief` mutation calls POST; success sets query cache.
- **Acceptance:** hook tests pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** `usePrBrief` must NOT throw on 404 — a 404 response must resolve to `null` data so the empty state renders rather than an error boundary.

---

### S7 — Build `BriefBlock` component (empty state + generated state)
- **Requirement:** REQ-7, REQ-8, REQ-9, REQ-10
- **Depends on:** S6
- **File(s):** `client/src/app/repos/[repoId]/pulls/[number]/_components/BriefBlock/BriefBlock.tsx` (new), `BriefBlock.test.tsx` (new)
- **Change:** New `BriefBlock` component. Props: `prId: string; repoId: string; intent: IntentCardData | null`. Calls `usePrBrief(prId)` on mount (GET). States: (1) loading — renders nothing or skeleton; (2) no brief (`data === null`) — renders "PR BRIEF" header, "Generate Brief" button, "not generated yet" label (associated via `aria-describedby`); (3) has brief — renders "PR BRIEF" header, `summary` string, refresh icon button; (4) `missing[]` non-empty — renders notice naming absent sources. Spinner replaces button (or overlays) while mutation pending. `aria-live="polite"` on status region. Calls `useGenerateBrief` mutation. `risk_areas` are passed to `IntentCard`/`RiskAreasBlock`. `review_focus` is NOT rendered here — it goes to `ReviewFocusBlock` (S8b).
- **Skills:** `react-best-practices`, `react-code-structure`, `react-testing-library`, `typescript-expert`
- **Tests:** `BriefBlock.test.tsx` — RTL tests for: (a) no brief: header + button + "not generated yet" label; (b) click "Generate Brief": spinner visible, button absent; (c) successful POST: summary + focus list visible, refresh button present; (d) POST error: error message + button re-enabled; (e) `missing: ['intent']`: notice text visible; (f) during pending: button is `disabled`; (g) render with existing brief + simulate refresh: old content visible during pending, new content on success.
- **Acceptance:** all RTL tests pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** Fetching must NOT happen in `BriefBlock` via inline `fetch` — all data access must go through `usePrBrief` / `useGenerateBrief` hooks.

---

### S8 — Render `risk_areas` inside `IntentCard`; add standalone `RiskAreasBlock` fallback
- **Requirement:** REQ-8
- **Depends on:** S7
- **File(s):** `client/src/app/repos/[repoId]/pulls/[number]/_components/IntentCard/IntentCard.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/RiskAreasBlock/RiskAreasBlock.tsx` (new)
- **Change:** Add optional `riskAreas?: StrictRisk[]` prop to `IntentCard`. When non-empty, render a "RISK AREAS" subsection below the out-of-scope list inside the card. Create `RiskAreasBlock` for the standalone fallback case (used when intent is absent). `OverviewTab` passes `riskAreas` to whichever component is mounted.
- **Skills:** `react-best-practices`, `react-testing-library`
- **Tests:** `IntentCard.test.tsx` — render with `riskAreas` populated; assert items appear below out-of-scope list. `RiskAreasBlock.test.tsx` — render standalone; assert items visible. `OverviewTab.test.tsx` (or `BriefBlock.test.tsx`) — mock GET 200 with intent present: `risk_areas` inside IntentCard; mock GET 200 with intent absent: `risk_areas` as standalone block (AC-3).
- **Acceptance:** RTL tests for AC-3 placement pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** `risk_areas` must NOT render in both `IntentCard` AND `RiskAreasBlock` simultaneously — the condition is exclusive on intent presence.

---

### S8b — Build `ReviewFocusBlock` component
- **Requirement:** REQ-9
- **Depends on:** S6
- **File(s):** `client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewFocusBlock/ReviewFocusBlock.tsx` (new), `ReviewFocusBlock.test.tsx` (new)
- **Change:** New `ReviewFocusBlock` component. Props: `items: ReviewFocusItem[]`. Renders a full-width card with header "REVIEW FOCUS — READ THESE FIRST" and a count badge (`items.length`). Each item renders as an `<a>` link with text `file:line — reason` navigating to `?tab=diff&file=<path>`. Returns `null` when `items` is empty.
- **Skills:** `react-best-practices`, `react-testing-library`
- **Tests:** RTL — render with 2 items: assert header, badge shows "2", both links visible with correct href. Render with empty array: assert null (block absent).
- **Acceptance:** tests pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** `ReviewFocusBlock` must NOT trigger navigation itself — it renders `<a>` links only; routing is handled by the browser/Next.js link.

---

### S9 — Mount `BriefBlock` in `OverviewTab`; wire `usePrBrief` on mount
- **Requirement:** REQ-7, REQ-8, REQ-9
- **Depends on:** S7, S8
- **File(s):** `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`
- **Change:** Import and render `BriefBlock` above the two-column grid. Pass `prId`, `repoId`, `intent` (from `usePrIntent`). Pass `brief?.risk_areas` down to `IntentCard` (when intent present) or render `RiskAreasBlock` (when intent absent). Render `ReviewFocusBlock` as a full-width block below the two-column grid, passing `brief?.review_focus ?? []`. The existing `IntentCard` / `IntentEmptyState` / `BlastRadiusBlock` layout is otherwise unchanged.
- **Skills:** `react-best-practices`, `next-best-practices`
- **Tests:** `OverviewTab.test.tsx` — mock GET `/pulls/:id/brief` 200 with intent present: assert `IntentCard` rendered and risk areas inside it; mock GET 404: assert "Generate Brief" button visible; mock GET `/pulls/:id/brief` 200 with blast absent: assert notice shows "Blast radius" (AC-3a).
- **Acceptance:** OverviewTab tests pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** `BriefBlock` must NOT be placed inside the two-column grid that constrains `IntentCard` and `BlastRadiusBlock` — it should render at the top of the tab, full-width.

---

### S10 — Wire `?file=<path>` scroll-to-file in `DiffTab`
- **Requirement:** REQ-9
- **Depends on:** None (independent of S1–S9 for file changes)
- **File(s):** `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx`
- **Change:** Read the `file` search param via `useSearchParams()`. Add a `useEffect` that fires when `file` changes: finds the DOM element for the matching file row (by `data-file-path` attribute or ref map) and calls `scrollIntoView({ behavior: 'smooth', block: 'start' })`. When `file` is absent or not found, no scroll occurs and no error is thrown (EC-7).
- **Skills:** `react-best-practices`, `next-best-practices`
- **Tests:** `DiffTab.test.tsx` — render with `?file=src/foo.ts`; assert `scrollIntoView` called on the matching element. Render with `?file=nonexistent.ts`; assert no error thrown and component renders normally.
- **Acceptance:** DiffTab tests pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** `useEffect` must NOT call `scrollIntoView` on every render — it must depend only on the `file` param value changing.

## Skills to invoke
- Backend (S1–S5): `zod`, `typescript-expert`, `drizzle-orm-patterns`, `onion-architecture`, `fastify-best-practices`, `response-schema`, `security`
- UI (S6–S10): `react-best-practices`, `react-code-structure`, `react-testing-library`, `next-best-practices`, `typescript-expert`

## Shared-file rules
- Backend owns writes to `server/src/vendor/shared/**`. The UI implementer reads and imports from `@devdigest/shared` / `client/src/vendor/shared` but never edits source files there.
- Neither implementer touches root `package.json` or `pnpm-lock.yaml`. If a new dependency is needed, stop and flag it.
- `ProjectContextRepository.listDocs` exists and reads content from the filesystem. `BriefExtractor` / `generateBrief` reads doc content via `fs.readFile` per doc path; skip docs that throw (EC-10).

## Validation

Self-verify (implementer runs per step):
- Backend step → `pnpm -C server typecheck` + `pnpm -C server test <path>` (or `test:it <path>` for DB-backed).
- UI step → `pnpm -C client typecheck` + `pnpm -C client test <path>`.

Final verify (implementer runs once, before reporting):
- Backend: `pnpm -C server lint && pnpm -C server test` (+ `pnpm -C server test:it` if integration tests were added).
- UI: `pnpm -C client lint && pnpm -C client test`.

## Open questions
~~1. `review_focus` link text~~ — **resolved:** link text is `file:line — reason` (e.g. `src/config.ts:12 — live Stripe key committed in plaintext`). No separate `label` field needed.
~~2. Rate limit~~ — **resolved:** separate 10/min counter, not shared with `intent/recompute`.
