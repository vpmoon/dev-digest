# get_conventions MCP Tool Implementation

## Goal

Replace the `get_conventions` MCP stub with a working tool that calls a new `GET /repos/:id/conventions-summary` route and returns a structured `ConventionsSummary` DTO derived purely from already-indexed DB data (symbols, file paths, file_facts). No LLM, no new indexing at request time.

## Non-goals

- No LLM calls — this is pure static analysis over indexed data.
- No new DB tables or migrations — all data comes from `symbols`, `file_facts`, `file_rank`, and `file_edges` which are already written by the indexer pipeline.
- No changes to the existing `GET /repos/:id/conventions` or any other conventions-module routes.
- No UI steps — this feature is MCP/API only.
- No changes to `client/`.
- No changes to the `conventions` table or `ConventionCandidate` contract.

## Requirements

- REQ-1: `GET /repos/:id/conventions-summary` returns a `ConventionsSummary` DTO validated against the shared Zod contract.
- REQ-2: The DTO is derived entirely from already-indexed rows in `symbols`, `file_facts`, `file_rank`, and the repo's file paths — no clone reads, no LLM calls.
- REQ-3: The DTO includes at minimum: `namingPatterns`, `fileStructurePatterns`, `importPatterns`, `testFilePatterns`, and `errorHandlingPatterns` — each a `string[]` of human-readable observations.
- REQ-4: When the index is absent or the repo is not found, the route returns a degraded-but-valid response with `degraded: true` and empty pattern arrays rather than a 404 or 500.
- REQ-5: The `get_conventions` MCP tool calls `GET /repos/:id/conventions-summary`, validates the response against the `ConventionsSummary` Zod schema, and returns structured content.
- REQ-6: The extraction logic lives in pure, unit-testable functions that accept raw DB rows and return pattern strings.
- REQ-7: `pnpm -C server typecheck` passes with zero new errors.

## Contracts

New shared contract — add to both vendor copies:

```ts
// server/src/vendor/shared/contracts/conventions-summary.ts
// client/src/vendor/shared/contracts/conventions-summary.ts  (backend writes; client copy is identical)
import { z } from 'zod';

export const ConventionPatternGroup = z.object({
  category: z.string(),
  observations: z.array(z.string()),
});
export type ConventionPatternGroup = z.infer<typeof ConventionPatternGroup>;

export const ConventionsSummary = z.object({
  repoId: z.string(),
  degraded: z.boolean().optional(),
  degradedReason: z.string().optional(),
  namingPatterns: z.array(z.string()),
  fileStructurePatterns: z.array(z.string()),
  importPatterns: z.array(z.string()),
  testFilePatterns: z.array(z.string()),
  errorHandlingPatterns: z.array(z.string()),
});
export type ConventionsSummary = z.infer<typeof ConventionsSummary>;
```

Both barrel files (`server/src/vendor/shared/index.ts` and `client/src/vendor/shared/index.ts`) must re-export from `./contracts/conventions-summary.js`.

## Backend steps

Strict-mode reminder: if a step contradicts a loaded skill, the implementer MUST stop and report the conflict in its final message. The implementer MUST NOT silently pick one over the other.

### B1 — Add `ConventionsSummary` shared contract to both vendor copies

- **Requirement:** REQ-1, REQ-3, REQ-5, REQ-7
- **Depends on:** None
- **File(s):**
  - `server/src/vendor/shared/contracts/conventions-summary.ts` (create)
  - `client/src/vendor/shared/contracts/conventions-summary.ts` (create, identical content)
  - `server/src/vendor/shared/index.ts` (edit — add `export * from './contracts/conventions-summary.js';`)
  - `client/src/vendor/shared/index.ts` (edit — add `export * from './contracts/conventions-summary.js';`)
- **Change:** Define the `ConventionsSummary` Zod schema (quoted verbatim in `## Contracts`) in both vendor copies and re-export from both barrels.
- **Skills:** `zod`, `typescript-expert`
- **Tests:** No behavior — purely a type/schema definition. Typechecks in both packages serve as the test.
- **Acceptance:** `pnpm -C server typecheck` and `pnpm -C client typecheck` are clean; `import { ConventionsSummary } from '@devdigest/shared'` resolves in both packages.
- **Red-flag check:** The two files are NOT identical — any divergence between `server/src/vendor/shared/contracts/conventions-summary.ts` and `client/src/vendor/shared/contracts/conventions-summary.ts` is a protocol violation.

### B2 — Add `getConventionsSummaryRows` to `RepoIntelRepository`

- **Requirement:** REQ-2, REQ-4
- **Depends on:** None
- **File(s):** `server/src/modules/repo-intel/repository.ts`
- **Change:** Add a method `getConventionsSummaryRows(repoId: string): Promise<{ symbols: CachedSymbolRow[]; filePaths: string[]; endpointCount: number }>` that queries `symbols` for all rows, `file_rank` for all file paths (falling back to `file_edges` paths if `file_rank` is empty), and `file_facts` for the total distinct endpoint count — all scoped to `repoId`. All three queries are independent and can be run with `Promise.all`. Returns the tuple even if all tables are empty (never throws).
- **Skills:** `drizzle-orm-patterns`, `onion-architecture`
- **Tests:** `server/src/modules/repo-intel/repository.test.ts` (hermetic, mock `Db`): assert that when all three queries return empty arrays the method returns `{ symbols: [], filePaths: [], endpointCount: 0 }`.
- **Acceptance:** `getConventionsSummaryRows` test passes AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** The method directly touches `t.conventions` or any table outside `symbols`, `file_rank`, `file_edges`, `file_facts`.

### B3 — Add pure extraction helpers in `server/src/modules/repo-intel/conventions-extract.ts`

- **Requirement:** REQ-2, REQ-3, REQ-6
- **Depends on:** None
- **File(s):** `server/src/modules/repo-intel/conventions-extract.ts` (create)
- **Change:** Implement and export five pure functions — `extractNamingPatterns`, `extractFileStructurePatterns`, `extractImportPatterns`, `extractTestFilePatterns`, `extractErrorHandlingPatterns` — each accepting `{ symbols: CachedSymbolRow[]; filePaths: string[]; endpointCount: number }` and returning `string[]`. Implementations use only regex pattern-counting over `name` and `path` strings from the input rows; no I/O, no DB, no clone reads. Examples: `extractNamingPatterns` counts camelCase hook names (`use[A-Z]`), PascalCase symbol names, kebab-case file names; `extractTestFilePatterns` counts `.test.`, `.spec.`, `__tests__/` occurrences; `extractImportPatterns` looks at file extension distribution and `index.ts` barrel presence; `extractErrorHandlingPatterns` looks for exported symbols named `Error`, `Exception`, or matching `*Error` in the symbol list.
- **Skills:** `typescript-expert`, `edge-cases`
- **Tests:** `server/src/modules/repo-intel/conventions-extract.test.ts` (hermetic): one test per function with a small fixture input (3–5 rows), asserting the returned array is non-empty and each string is human-readable (non-empty, no raw regex).
- **Acceptance:** All five extraction-function tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** Any extraction function imports from Drizzle, `fs`, or any DB module — these must be pure in-memory functions.

### B4 — Add `getConventionsSummary` method to `RepoIntelService`

- **Requirement:** REQ-1, REQ-2, REQ-4
- **Depends on:** B2, B3
- **File(s):** `server/src/modules/repo-intel/service.ts`
- **Change:** Add `async getConventionsSummary(repoId: string): Promise<ConventionsSummary>`. It calls `this.repo.getRepoBasics(repoId)` to gate existence, calls `this.repo.getConventionsSummaryRows(repoId)`, passes the result to all five extraction helpers from B3, and assembles a `ConventionsSummary`. When `getRepoBasics` returns `null` or `repoIntelEnabled` is false, return `{ repoId, degraded: true, degradedReason: 'no_data', namingPatterns: [], fileStructurePatterns: [], importPatterns: [], testFilePatterns: [], errorHandlingPatterns: [] }`.
- **Skills:** `onion-architecture`, `typescript-expert`
- **Tests:** `server/src/modules/repo-intel/service.conventions.test.ts` (hermetic, mock `container` and `repo`): assert (a) degraded path returns all-empty arrays and `degraded: true`, (b) happy-path with minimal fixture rows returns at least one observation string per category.
- **Acceptance:** Service tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** The method calls `resolveFeatureModel`, `container.llm`, or any LLM/AI adapter — this step must be LLM-free.

### B5 — Add `GET /repos/:id/conventions-summary` route with response schema

- **Requirement:** REQ-1, REQ-4, REQ-7
- **Depends on:** B1, B4
- **File(s):** `server/src/modules/repo-intel/routes.ts`
- **Change:** Add `app.get('/repos/:id/conventions-summary', { schema: { params: IdParams, response: { 200: ConventionsSummary } } }, async (req) => { await getContext(container, req); return container.repoIntel.getConventionsSummary(req.params.id); })` to the existing `repoIntelRoutes` plugin. Import `ConventionsSummary` from `@devdigest/shared`.
- **Skills:** `fastify-best-practices`, `response-schema`, `onion-architecture`
- **Tests:** `server/src/modules/repo-intel/routes.conventions.test.ts` (hermetic with `app.inject`): assert 200 with valid `ConventionsSummary` body for a stubbed service, and assert the degraded path also returns 200 (not 404/500) with `degraded: true`.
- **Acceptance:** Route tests pass, `ConventionsSummary` Zod schema is declared in `schema.response[200]`, AND `pnpm -C server typecheck` is clean. Response body matches `ConventionsSummary` with no extra keys.
- **Red-flag check:** The route handler returns a raw Drizzle row or the response body contains any column name not present in the `ConventionsSummary` Zod schema (e.g. `workspace_id`, `created_by`, or unmapped snake_case column names).

### B6 — Replace the `get_conventions` MCP stub with the real implementation

- **Requirement:** REQ-5, REQ-7
- **Depends on:** B1, B5
- **File(s):** `server/src/mcp/tools/get-conventions.ts`
- **Change:** Replace the stub handler with one that calls `apiGet('/repos/${input.repoId}/conventions-summary', ConventionsSummary)`, returns `{ content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }` on success, and returns `{ isError: true, content: [{ type: 'text', text: message }] }` on `ApiClientError`. Update `outputSchema` from the stub literal to `ConventionsSummary.shape`. Remove the stub `GetConventionsOutputSchema`. Input schema stays as `GetConventionsInput` (unchanged — already has `repoId: z.string().min(1)`).
- **Skills:** `typescript-expert`, `zod`
- **Tests:** `server/src/mcp/tools/get-conventions.test.ts` — replace the stub-only test with two tests: (a) mock `apiGet` returning a valid `ConventionsSummary` fixture → `structuredContent` matches fixture and `isError` is undefined; (b) mock `apiGet` throwing `ApiClientError` → `isError: true` and `content[0].text` contains the error message. Use `vi.mock('../client.js')` to intercept `apiGet`.
- **Acceptance:** Both tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** The updated tool handler swallows an `ApiClientError` and returns `stub: true`, or returns a result where `isError` is absent when `apiGet` threw — the error path must unconditionally set `isError: true`.

## UI steps

None.

## Skills to invoke

- Backend: `zod`, `typescript-expert`, `onion-architecture`, `drizzle-orm-patterns`, `fastify-best-practices`, `response-schema`, `edge-cases`
- UI: None.

## Shared-file rules

- **Backend owns `server/src/vendor/shared/`** — the backend implementer writes the new `conventions-summary.ts` file there AND writes the identical copy to `client/src/vendor/shared/contracts/conventions-summary.ts`.
- Neither implementer touches `root package.json` or `pnpm-lock.yaml`. No new dependencies are required; `ConventionsSummary` uses only `zod` which is already in both packages.
- The client vendor copy is a byte-for-byte mirror of the server vendor copy. If a future revision changes the schema, both files are updated in the same commit.

## Validation

Self-verify (implementer runs per step):
- Backend step → `pnpm -C server typecheck` + `pnpm -C server test <path>` (or `test:it <path>` for DB-backed).
- UI step → not applicable.

Final verify (implementer runs once, before reporting):
- Backend: `pnpm -C server lint && pnpm -C server test`.
- UI: not applicable.

## Open questions

None. All file paths verified against the codebase. The `conventions` DB table exists (in `schema/knowledge.ts`) but belongs to the LLM-extraction workflow in `modules/conventions/`; this plan deliberately reads a different set of tables (`symbols`, `file_rank`, `file_facts`) and writes no rows.
