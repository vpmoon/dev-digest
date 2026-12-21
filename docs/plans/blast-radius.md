# Blast Radius Feature

## Goal
Surface blast-radius data on the PR Overview tab (Tree and Graph views) and replace the `get_blast_radius` MCP stub with a real implementation backed by a new `GET /pulls/:id/blast` API endpoint.

## Non-goals
- "Prior PRs touching these files" section — no data source exists; UI renders a TODO placeholder only.
- Full-index blast (T3 persistent path) is already implemented in `repoIntel.getBlastRadius`; this plan does not change the index pipeline.
- Authentication changes — the endpoint uses the existing `LocalNoAuthProvider` / `getContext` pattern.
- New DB migrations — no new tables are needed.

## Requirements
- REQ-1: `GET /pulls/:id/blast` returns a `BlastRadius`-shaped JSON response or a graceful degraded variant.
- REQ-2: The mapping from `BlastResult` to `BlastRadius` groups `callers` by `viaSymbol`, collects endpoints and crons from `factsByFile` per group, and enforces the `MAX_CALLERS_PER_SYMBOL` cap per downstream entry.
- REQ-3: `summary` is built as `"N symbols · M callers · P endpoints · Q crons"`, with a degraded note appended when `degraded: true`.
- REQ-4: The `BlastRadius` shared contract is extended with `degraded?: boolean` and `degraded_reason?: string` optional fields.
- REQ-5: The `get_blast_radius` MCP tool calls `GET /pulls/:id/blast` and returns structured content matching the `BlastRadius` contract.
- REQ-6: `BlastRadiusBlock` renders a stats bar, Tree/Graph toggle, and a collapsible downstream list (Tree view) on the PR Overview tab.
- REQ-7: Tree view shows each downstream symbol's callers as file:line links built with `githubBlobUrl`, plus endpoint and cron badges.
- REQ-8: Graph view renders a DAG of changed symbols → callers → endpoints/crons using `mermaid` (already in `client/package.json`).
- REQ-9: When `degraded: true`, the UI shows a warning banner with `degraded_reason`.
- REQ-10: Labels are sourced from `client/messages/en/blast.json`.

## Contracts

The `BlastRadius` Zod schema in BOTH `server/src/vendor/shared/contracts/brief.ts` AND `client/src/vendor/shared/contracts/brief.ts` gains two optional fields. All other types (`DownstreamImpact`, `BlastCaller`, `ChangedSymbol`) are unchanged.

```ts
// File: server/src/vendor/shared/contracts/brief.ts  (and mirrored client copy)
export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
  degraded: z.boolean().optional(),
  degraded_reason: z.string().optional(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;
```

## Backend steps

Strict-mode reminder: if a step contradicts a loaded skill, the implementer MUST stop and report the conflict in its final message. The implementer MUST NOT silently pick one over the other.

### B1 — Extend BlastRadius contract with degraded fields
- **Requirement:** REQ-4
- **Depends on:** None
- **File(s):** `server/src/vendor/shared/contracts/brief.ts`
- **Change:** Add `degraded: z.boolean().optional()` and `degraded_reason: z.string().optional()` to the `BlastRadius` z.object definition. Both fields are optional and backward-compatible — existing callers that do not set them are unaffected.
- **Skills:** `zod`, `typescript-expert`
- **Tests:** No new test file needed — the contract change is verified by typecheck and by B3's mapper test which asserts the shape.
- **Acceptance:** `pnpm -C server typecheck` is clean. The `BlastRadius` type now includes `degraded?: boolean` and `degraded_reason?: string`.
- **Red-flag check:** `degraded` is added as a required field (`z.boolean()` without `.optional()`). If required, every existing caller that constructs a `BlastRadius` object without `degraded` will fail typecheck.

### B2 — Mirror contract change in client vendor copy
- **Requirement:** REQ-4
- **Depends on:** B1
- **File(s):** `client/src/vendor/shared/contracts/brief.ts`
- **Change:** Apply the same two optional field additions as B1. This file is a byte-for-byte mirror of the server vendor copy — keep the `BlastRadius` block identical.
- **Skills:** `zod`
- **Tests:** `pnpm -C client typecheck` clean.
- **Acceptance:** `pnpm -C client typecheck` is clean AND the `BlastRadius` z.object block in the two files is identical.
- **Red-flag check:** The two files diverge (e.g., one has `degraded_reason` and the other does not). A line-level diff of the `BlastRadius` block between the two files must be empty.

### B3 — Pure mapper: BlastResult → BlastRadius
- **Requirement:** REQ-2, REQ-3
- **Depends on:** B1
- **File(s):** `server/src/modules/blast/mapper.ts` (new file)
- **Change:** Create a pure exported function `mapBlastResult(result: BlastResult): BlastRadius` that: (a) passes `changedSymbols` through as `changed_symbols` (mapping `name`/`file`/`kind`); (b) groups `callers` by `viaSymbol`, for each group taking at most `MAX_CALLERS_PER_SYMBOL` entries, mapping `caller.symbol` → `BlastCaller.name`; (c) for each group, collects deduplicated `endpoints_affected` and `crons_affected` from `result.factsByFile ?? {}` keyed on each caller's `file`; (d) builds `summary` as `"N symbols · M callers · P endpoints · Q crons"`, appending `" (degraded: <reason>)"` when `result.degraded` is true; (e) sets `degraded` and `degraded_reason` on the output when `result.degraded` is true. No I/O, no imports from adapters or DB.
- **Skills:** `typescript-expert`, `zod`
- **Tests:** `server/src/modules/blast/mapper.test.ts` — hermetic unit tests: (1) groups callers correctly by viaSymbol; (2) caps per-group callers at MAX_CALLERS_PER_SYMBOL; (3) deduplicates endpoints/crons from factsByFile across caller files in the same group; (4) summary string format for non-degraded and degraded cases; (5) empty BlastResult produces `downstream: []` and `"0 symbols · 0 callers · 0 endpoints · 0 crons"`.
- **Acceptance:** All 5 test cases in `mapper.test.ts` pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** Mapper file contains any import from `../../adapters/`, `../../db/`, or `../repo-intel/service.ts`. The mapper must be a pure function with zero I/O imports.

### B4 — Blast service (thin orchestration)
- **Requirement:** REQ-1, REQ-2
- **Depends on:** B3
- **File(s):** `server/src/modules/blast/service.ts` (new file)
- **Change:** Create `BlastService` class with constructor accepting `Container`. Implement `getBlastRadius(prId: string, workspaceId: string): Promise<BlastRadius>`. It: (a) queries `t.pullRequests` with `and(eq(...workspaceId), eq(...id))` to resolve PR + `repoId`; (b) queries `t.prFiles` for `path` where `prId = prId`; (c) calls `container.repoIntel.getBlastRadius(repoId, filePaths)`; (d) calls `mapBlastResult()` and returns the result. Throws `NotFoundError` from `../../platform/errors.js` if the PR is not found.
- **Skills:** `onion-architecture`, `drizzle-orm-patterns`
- **Tests:** `server/src/modules/blast/service.test.ts` — inject mock `container.repoIntel` via `ContainerOverrides`. Assert: PR-not-found throws `NotFoundError`; happy path with files returns correctly mapped `BlastRadius`; PR with zero files calls `getBlastRadius` with empty array and returns degraded result.
- **Acceptance:** All 3 test cases in `service.test.ts` pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** Service imports from `../../adapters/` directly (e.g., any ripgrep or codeindex import). All external I/O must flow through `container`.

### B5 — Blast route: GET /pulls/:id/blast
- **Requirement:** REQ-1
- **Depends on:** B4
- **File(s):** `server/src/modules/blast/routes.ts` (new file)
- **Change:** Create a Fastify plugin exporting a default async function. Register `GET /pulls/:id/blast` with `schema: { params: IdParams, response: { 200: BlastRadius } }` (import `BlastRadius` from `@devdigest/shared`). Handler: call `getContext`, then `new BlastService(container).getBlastRadius(req.params.id, workspaceId)`, return result directly.
- **Skills:** `fastify-best-practices`, `response-schema`, `onion-architecture`
- **Tests:** `server/src/modules/blast/routes.test.ts` — use Fastify test-app injection pattern. Assert: (1) 200 response body parses against `BlastRadius`; (2) 404 on unknown PR id; (3) response body has no extra keys beyond the schema (Fastify serializer strips undeclared keys).
- **Acceptance:** All 3 test cases in `routes.test.ts` pass AND `pnpm -C server typecheck` is clean AND the route declares `schema.response[200]`.
- **Red-flag check:** Route handler directly calls `container.repoIntel.getBlastRadius()` or runs Drizzle queries inline. Both must be fully delegated to `BlastService`.

### B6 — Register blast module in module registry
- **Requirement:** REQ-1
- **Depends on:** B5
- **File(s):** `server/src/modules/index.ts`
- **Change:** Add `import blast from './blast/routes.js'` and add `blast` as an entry in the `modules` object. No extra prefix — `GET /pulls/:id/blast` matches the existing `/pulls` family without a module-level prefix.
- **Skills:** `fastify-best-practices`
- **Tests:** Existing server typecheck suffices; no new test needed for the registration line.
- **Acceptance:** `pnpm -C server typecheck` is clean AND `GET /pulls/:id/blast` appears in Fastify's printed route list at startup.
- **Red-flag check:** The blast plugin is registered with an extra prefix (e.g., `app.register(blast, { prefix: '/blast' })`), making the actual path `/blast/pulls/:id/blast`.

### B7 — Replace get_blast_radius MCP stub
- **Requirement:** REQ-5
- **Depends on:** B5
- **File(s):** `server/src/mcp/tools/get-blast-radius.ts`
- **Change:** Replace the stub implementation: (1) import `BlastRadius` from `@devdigest/shared`; (2) replace `GetBlastRadiusOutputSchema` with `BlastRadius`; (3) in the handler, call `apiGet('/pulls/${input.pullId}/blast', BlastRadius)` and return `{ content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }` on success; (4) on `ApiClientError`, return `{ isError: true, content: [{ type: 'text', text: message }] }`.
- **Skills:** `zod`, `typescript-expert`
- **Tests:** `server/src/mcp/tools/get-blast-radius.test.ts` — replace the existing stub test with: (1) mock `../client.js` `apiGet` to return a valid `BlastRadius` fixture; assert `structuredContent` parses against `BlastRadius` and `stub` field is absent; (2) mock `apiGet` to throw `ApiClientError`; assert `isError: true` and error message present.
- **Acceptance:** Both new test cases pass AND `pnpm -C server typecheck` is clean AND `structuredContent` no longer contains `stub: true`.
- **Red-flag check:** The updated tool still returns a `stub` field in `structuredContent` or `outputSchema` still contains `stub: z.literal(true)`. The old schema must be fully removed.

## UI steps

Strict-mode reminder: if a step contradicts a loaded skill, the implementer MUST stop and report the conflict in its final message. The implementer MUST NOT silently pick one over the other.

### U1 — Blast radius API hook
- **Requirement:** REQ-1, REQ-6
- **Depends on:** B2 (for the shared type), B5 (endpoint must exist for integration; can develop against a mock)
- **File(s):** `client/src/lib/hooks/blast.ts` (new file), `client/src/lib/hooks/index.ts`
- **Change:** Create `useBlastRadius(prId: string | null | undefined)` using TanStack Query: `queryKey: ['blast', prId]`, `queryFn: () => api.get<BlastRadius>('/pulls/${prId}/blast')`, `enabled: !!prId`. Re-export from `hooks/index.ts` by adding `export * from './blast'`.
- **Skills:** `react-best-practices`, `typescript-expert`
- **Tests:** `client/src/lib/hooks/blast.test.ts` — mock `fetch` via test setup. Assert: hook returns `BlastRadius`-shaped data on 200; `isError` is true on non-2xx; hook is disabled when `prId` is null.
- **Acceptance:** All 3 test cases pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** Hook defines its own local `BlastRadius` type instead of importing from `@devdigest/shared`. The type must come from the shared contract.

### U2 — BlastRadiusBlock: Tree view
- **Requirement:** REQ-6, REQ-7, REQ-9, REQ-10
- **Depends on:** B2, U1
- **File(s):** `client/src/components/blast-radius/BlastRadiusBlock.tsx` (new), `client/src/components/blast-radius/BlastRadiusBlock.test.tsx` (new)
- **Change:** Create `BlastRadiusBlock` client component. Props: `{ prId: string; repoFullName: string; headSha: string }`. Uses `useBlastRadius(prId)` and `useTranslations('blast')`. Renders: (1) loading skeleton when `isLoading`; (2) degraded warning banner showing `data.degraded_reason` when `data?.degraded`; (3) stats bar using `blast.stat.*` label keys and counts from `data.changed_symbols.length`, total callers, total endpoints, total crons; (4) Tree/Graph toggle buttons (`blast.view.tree` / `blast.view.graph`); (5) in Tree view — a `<details>` element per `downstream` entry with caller links built via `githubBlobUrl(repoFullName, headSha, caller.file, caller.line)` and endpoint/cron badge spans; (6) `blast.noDownstream` message when `downstream` is empty; (7) "Prior PRs touching these files" as a static `<details>` with placeholder text. Graph view slot is a `<div>` placeholder rendered by U3.
- **Skills:** `react-best-practices`, `react-code-structure`, `next-best-practices`
- **Tests:** `BlastRadiusBlock.test.tsx` using RTL + vitest: (1) stats bar counts match fixture data; (2) degraded banner renders when `degraded: true` with reason text; (3) a caller link renders with correct `href` from `githubBlobUrl`; (4) toggle button click switches active view label.
- **Acceptance:** All 4 test cases pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** Component calls `fetch()` or `api.get()` directly instead of going through `useBlastRadius`. All data fetching must go through the hook.

### U3 — BlastRadiusBlock: Graph view (mermaid)
- **Requirement:** REQ-8
- **Depends on:** U2
- **File(s):** `client/src/components/blast-radius/BlastRadiusGraph.tsx` (new), `client/src/components/blast-radius/BlastRadiusGraph.test.tsx` (new)
- **Change:** Create `BlastRadiusGraph` client component. Props: `{ data: BlastRadius; ariaLabel: string }`. Builds a mermaid `graph LR` definition string: for each `downstream` entry, add edge `changedSymbol --> callerName` for each caller, and `callerName --> endpoint` for each `endpoints_affected`. Uses dynamic `import('mermaid')` inside `useEffect` (to avoid SSR failure) and calls `mermaid.render()` to produce an SVG string, which is set via `dangerouslySetInnerHTML`. Container `<div>` has `aria-label` from `blast.graph.ariaLabel`. When `data.downstream` is empty, renders `blast.graph.empty` label text instead. `BlastRadiusBlock` renders this component in Graph view mode (replacing the placeholder `<div>` from U2).
- **Skills:** `react-best-practices`, `next-best-practices`
- **Tests:** `BlastRadiusGraph.test.tsx` — mock `mermaid` via `vi.mock('mermaid', ...)`. Assert: (1) renders `aria-label`; (2) renders `blast.graph.empty` text when `downstream` is empty; (3) `mermaid.render` is called with a string containing `graph LR`; (4) component does not throw when `data.downstream` has entries.
- **Acceptance:** All 4 test cases pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** `mermaid` is imported at the top level of the module (not inside `useEffect`). Top-level mermaid import fails at SSR. Import must be inside `useEffect` with `import('mermaid')`.

### U4 — Add BlastRadiusBlock to OverviewTab
- **Requirement:** REQ-6
- **Depends on:** U2, U3
- **File(s):** `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`, and the page component that renders `OverviewTab` (likely `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` or its layout).
- **Change:** Import `BlastRadiusBlock` and render it after the `IntentCard`/`IntentEmptyState` block and before the PR body `<section>`. Add `repoFullName: string` and `headSha: string` to `OverviewTabProps`. Thread these two new props from the calling page — `headSha` comes from `PrDetail.head_sha`; `repoFullName` comes from a separate `useRepo(repoId)` call in the page (since `PrDetail` does not carry it). Do not add `full_name` to `PrDetail`.
- **Skills:** `react-best-practices`, `react-code-structure`
- **Tests:** Add or update `OverviewTab.test.tsx`: assert `BlastRadiusBlock` is rendered when `prId`, `repoFullName`, and `headSha` are provided; assert it is not rendered when `prId` is falsy.
- **Acceptance:** Test cases pass AND `pnpm -C client typecheck` is clean AND `BlastRadiusBlock` appears in the rendered OverviewTab when props are present.
- **Red-flag check:** `OverviewTab` calls `useBlastRadius` directly instead of delegating entirely to `BlastRadiusBlock`. The hook call must stay inside `BlastRadiusBlock` only.

## Skills to invoke

- Backend: `onion-architecture`, `fastify-best-practices`, `response-schema`, `drizzle-orm-patterns`, `zod`, `typescript-expert`
- UI: `react-best-practices`, `react-code-structure`, `next-best-practices`, `react-testing-library`, `typescript-expert`, `zod`

## Shared-file rules

- **Backend owns `server/src/vendor/shared/`**. Only the backend implementer writes `server/src/vendor/shared/contracts/brief.ts` (B1). The UI implementer applies the identical change to `client/src/vendor/shared/contracts/brief.ts` (B2) only after B1 is committed and must not independently modify the server copy.
- **Neither implementer touches root `package.json` or `pnpm-lock.yaml`**, or any workspace-level lock file. `mermaid` and `recharts` are already in `client/package.json`; no new dependency is required.
- If any step turns out to require a new dependency, the implementer MUST stop and flag it rather than adding it silently.

## Validation

Self-verify (implementer runs per step):
- Backend step → `pnpm -C server typecheck` + `pnpm -C server test <path>` (hermetic) or `pnpm -C server test:it <path>` (DB-backed).
- UI step → `pnpm -C client typecheck` + `pnpm -C client test <path>`.

Final verify (implementer runs once, before reporting):
- Backend: `pnpm -C server lint && pnpm -C server test`.
- UI: `pnpm -C client lint && pnpm -C client test`.

## Open questions
- **`factsByFile` crons field format**: `BlastResult.factsByFile` stores `{ endpoints: string[]; crons: string[] }` per file. The mapper uses `factsByFile[callerFile]?.crons ?? []`. It is not confirmed whether cron strings have a standard format used elsewhere in the codebase. The backend implementer should check `extractEndpoints` and `file_facts` pipeline output before deciding how to display crons in the UI badge.
- **`repoFullName` in OverviewTab**: `PrDetail` has `head_sha` but not the repo `full_name` (owner/name string). The UI implementer must confirm how the calling page obtains `repoFullName` (expected: a separate `useRepo(repoId)` call) and thread it through to `OverviewTab`. If `useRepo` does not return `full_name`, check `Repo` type in `@devdigest/shared` for the correct field name.
