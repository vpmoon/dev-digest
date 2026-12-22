# Plan Verifier Report — pr-brief
Date: 2026-12-23  
Plan: `docs/plans/pr-brief.md`  
Diff range: `928b01a14dd1fb5b889925c4c208a15206bd0bc5...HEAD`  
Files changed: 99 files, 17,129 insertions, 333 deletions

---

## Requirements matrix

- **REQ-1** `GET /pulls/:id/brief` returns the latest `PrBriefRecord` or 404.
  - Verdict: ✅ SATISFIED
  - Evidence: `server/src/modules/reviews/routes.ts:302`

- **REQ-2** `POST /pulls/:id/brief` assembles a prompt, calls LLM once, strips invalid items, persists to `pr_brief`, returns `PrBriefRecord`.
  - Verdict: ✅ SATISFIED
  - Evidence: `routes.ts:325`, `service.ts:260`, `brief-extractor.ts:246`, `brief-extractor.ts:260-293`, `service.ts:313`

- **REQ-3** Server pre-computes `focus_candidates[]` ranked by Smart Diff role / blast callers / lines changed; `risk_candidates[]` from high blast, out-of-scope, new deps; LLM writes only explanations.
  - Verdict: ⚠️ PARTIAL
  - Evidence: `service.ts:231-262` (focus + blast callers shipped), `service.ts:265-291` (blast downstream + out-of-scope shipped)
  - Gap: "New deps detected from patch" risk candidates **not implemented** — only two of three `riskCandidates` sources present.

- **REQ-4** Two schemas `PrBriefLlmOutput` / `PrBriefRecord`; invalid items stripped server-side; never 503.
  - Verdict: ✅ SATISFIED
  - Evidence: `server/src/vendor/shared/contracts/brief.ts:134-190`, `brief-extractor.ts:260-293`

- **REQ-5** `missing[]` persisted in JSONB; "data unavailable" notice survives page reload.
  - Verdict: ✅ SATISFIED
  - Evidence: `brief-extractor.ts:214-217`, `brief-extractor.ts:302`, `brief.ts:177`, `BriefBlock.tsx:177-183`

- **REQ-6** Project Context docs from DB fetched, included as "Specs" section in prompt, truncated to 4000 chars.
  - Verdict: ✅ SATISFIED
  - Evidence: `service.ts:296-301`, `brief-extractor.ts:224-239`, `brief-extractor.ts:71-85` (`SPECS_MAX_CHARS = 4000`)

- **REQ-7** PR Brief block renders on Overview tab; empty state shows "Generate Brief" button.
  - Verdict: ✅ SATISFIED
  - Evidence: `OverviewTab.tsx:42`, `BriefBlock.tsx:138-158`

- **REQ-8** `risk_areas` inside `IntentCard` when intent present; standalone `RiskAreasBlock` fallback when absent.
  - Verdict: ✅ SATISFIED
  - Evidence: `IntentCard.tsx:140-152`, `OverviewTab.tsx:48-57`, `RiskAreasBlock.tsx:49`

- **REQ-9** `ReviewFocusBlock` full-width below Intent+Blast row; header "REVIEW FOCUS — READ THESE FIRST" + badge; links `file:line — reason`; absent when empty; DiffTab scrolls to `?file=<path>`.
  - Verdict: ✅ SATISFIED
  - Evidence: `ReviewFocusBlock.tsx:72-89`, `OverviewTab.tsx:61`, `DiffTab.tsx:88-93`

- **REQ-10** Regeneration keeps existing brief visible during pending; replaces only on success.
  - Verdict: ✅ SATISFIED
  - Evidence: `BriefBlock.tsx:109`, `reviews.ts:230`, `BriefBlock.test.tsx:111-130`

- **REQ-11** `POST /pulls/:id/brief` rate-limited 10 req/min; workspace-scoped `getContext`; `INJECTION_GUARD` appended.
  - Verdict: ✅ SATISFIED
  - Evidence: `routes.ts:347`, `routes.ts:350`, `brief-extractor.ts:202`

---

## Steps matrix

| Step | Verdict | Key gap |
|------|---------|---------|
| S1 — contracts in shared | ✅ SATISFIED | — |
| S2 — repo `upsertBrief`/`getBrief` | ✅ SATISFIED | — |
| S3 — `BriefExtractor` | ✅ SATISFIED | — |
| S4 — routes GET/POST | ⚠️ PARTIAL | Missing unauthenticated-POST auth test (plan test `(e)`) |
| S5 — `ReviewService.generateBrief` | ⚠️ PARTIAL | New-deps risk candidates absent; `out_of_scope_paths` field access may be runtime error |
| S6 — `usePrBrief` / `useGenerateBrief` hooks | ⚠️ PARTIAL | No hook-level unit test file created |
| S7 — `BriefBlock` component | ⚠️ PARTIAL | `intent` prop omitted from component (plan specifies it; impl delegates to OverviewTab) |
| S8 — `RiskAreasBlock` + `IntentCard` risk | ⚠️ PARTIAL | `IntentCard.test.tsx` absent; OverviewTab AC-3 intent-present/absent tests absent |
| S8b — `ReviewFocusBlock` | ✅ SATISFIED | — |
| S9 — mount in `OverviewTab` | ✅ SATISFIED | — |
| S10 — `?file=` scroll in DiffTab | ⚠️ PARTIAL | `data-file-path` only on SmartDiff path; fallback DiffViewer path silently does nothing |

---

## Red-flag checks

All plan-defined red-flag checks are **clear**. No violations found.

---

## Typecheck / test run

| Check | Result |
|-------|--------|
| `pnpm -C server typecheck` | ✅ pass |
| `pnpm -C client typecheck` | ❌ fail — `ContextTab.bad.test.tsx:26,39,45` (unrelated to pr-brief) |
| `server` brief contracts tests (27) | ✅ pass |
| `server` BriefExtractor tests (6) | ✅ pass |
| `client` full test suite (98 tests) | ✅ pass, 1 skipped |

---

## Plan-vs-reality drift (notable)

- `server/src/prompts/injection-guard.ts` — created but not listed in any step's `File(s):`; clearly intentional.
- `client/src/vendor/shared/contracts/brief.ts` — client vendor copy updated; not in any step's file list.
- `server/src/db/schema/reviews.ts` — touched for `$type<PrBriefRecord>()`; not in S2's file list.
- Large block of unrelated `project-context` milestone files in diff — not plan violations.
- `ContextTab.bad.test.tsx` — breaks client typecheck; not from pr-brief steps.

---

## Recommended follow-up actions

1. **S4**: Add missing unauthenticated-POST auth guard test to `server/test/brief.it.test.ts`.
2. **S5**: Verify `intent?.out_of_scope_paths` field access — schema uses `out_of_scope: string[]`, not `out_of_scope_paths`; may be a silent runtime undefined.
3. **S6**: Add `usePrBrief` / `useGenerateBrief` hook unit tests.
4. **S8**: Add `IntentCard.test.tsx`; update `OverviewTab.test.tsx` to cover intent-present vs. intent-absent AC-3 placement.
5. **Unrelated**: Fix `ContextTab.bad.test.tsx` typecheck errors (blocks `pnpm -C client typecheck`).
