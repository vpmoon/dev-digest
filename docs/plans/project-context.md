# Project Context

## Goal
Give DevDigest agents domain knowledge by letting users attach named markdown documents (from `.devdigest/specs/` or manually added) to agents and skills. At run time, attached documents are injected verbatim into the prompt under a guarded untrusted block so the reviewer can cite project-specific rules as evidence. Injected documents are surfaced in the run detail panel for auditability.

## Non-goals
- Semantic / vector search across document content (repo-intel `code_chunks` pipeline).
- Automatic document discovery from paths outside `.devdigest/specs/`.
- Auto-reindex on filesystem change (no polling/watcher).
- Multi-workspace document isolation beyond the existing workspace-scoped query pattern.
- Rich WYSIWYG document editor (basic markdown textarea only).
- Git commit on document save (disk overwrite only, no VCS operation).

## Requirements
- REQ-1: When the user navigates to `/context`, the page displays all `.md` files from `.devdigest/specs/` plus manually-added files, grouped by folder.
- REQ-2: The page toolbar exposes add-file (+), refresh; refresh re-scans `.devdigest/specs/` and merges with persisted manually-added files.
- REQ-3: Selecting a file opens a right panel with Preview and Edit tabs; the Edit tab lets the user save via `PUT /context/files/:path` which atomically overwrites the file on disk.
- REQ-4: The right panel shows a "Used by N agents" badge sourced from `GET /context/files/:path/usage`.
- REQ-5: An index status footer shows "Indexed: N files · M chunks · last Xm ago" from `GET /context/index-status`.
- REQ-6: Clicking Preview on any document opens an inline modal showing the markdown rendered as HTML without navigating away.
- REQ-7: The Agent Context tab header shows "Project context X of Y attached" with a filter box, subtitle, and footer note.
- REQ-8: Each Agent Context row has a drag handle, toggle checkbox, filename, folder tag, category badge, and Preview button.
- REQ-9: Toggling a document ON calls `POST /agents/:id/context`; toggling OFF calls `DELETE /agents/:id/context/:docId`; both optimistically update the UI.
- REQ-10: Dragging a row in the Agent Context tab calls `PUT /agents/:id/context/reorder` with the full ordered ID list and persists `agent_context.order`.
- REQ-11: The Agent Context tab shows a token estimate footer "≈ N tokens" computed as `ceil(total_chars / 4)` for all currently-attached documents.
- REQ-12: The Skill Context tab header shows "Project context X attached" with a filter box, subtitle, and a SERIALIZES AS block showing the exact markdown that will be injected.
- REQ-13: Skill Context rows have a drag handle, attach/detach checkbox, filename, folder tag, and Preview button; dragging calls `PUT /skills/:id/context/reorder`.
- REQ-14: At agent run time the system collects attached documents in order (direct agent attachments first, then inherited from enabled skills in skill-link order), deduplicates, reads each from disk, wraps each via `wrapUntrusted('spec-N', content)`, and injects under `## Project context` via the existing `specs` slot in `assemblePrompt`.
- REQ-15: `RunTrace.specs_read` is set to the array of paths successfully read and injected; each read emits a log entry "context: read specs/X.md (N chars)".
- REQ-16: The run detail panel renders an expandable "Project context — attached specs (untrusted)" row in Prompt Assembly, and a "Specs read" row in Configuration listing paths from `specs_read`.
- REQ-17: Document paths are validated server-side to be relative paths under the repo clone root; traversal paths return 400.
- REQ-18: `agent_context` and `skill_context` link tables enforce a max of 20 attached documents per agent/skill at the DB constraint level; the API returns 422 with `code: "context_limit_exceeded"` when exceeded.

## Contracts

### New file: `server/src/vendor/shared/contracts/project-context.ts`

```typescript
import { z } from 'zod';

export const ContextDocCategory = z.enum(['spec', 'docs', 'insights']);
export type ContextDocCategory = z.infer<typeof ContextDocCategory>;

export const ContextDoc = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  path: z.string(),            // relative path under repo clone root
  name: z.string(),            // display name (filename without extension)
  folder: z.string(),          // folder portion for grouping
  size: z.number().int(),      // bytes
  category: ContextDocCategory,
  isManual: z.boolean(),       // true = manually added, false = auto-scanned
  createdAt: z.string(),
});
export type ContextDoc = z.infer<typeof ContextDoc>;

export const ContextDocUsage = z.object({
  agent_count: z.number().int(),
});
export type ContextDocUsage = z.infer<typeof ContextDocUsage>;

export const ContextIndexStatus = z.object({
  files_count: z.number().int(),
  chunks_count: z.number().int(),
  last_indexed_at: z.string().nullable(),  // ISO string or null
});
export type ContextIndexStatus = z.infer<typeof ContextIndexStatus>;

export const AgentContextLink = z.object({
  id: z.string().uuid(),           // context_doc.id
  path: z.string(),
  name: z.string(),
  folder: z.string(),
  category: ContextDocCategory,
  order: z.number().int(),
  enabled: z.boolean(),            // attached = true
  charCount: z.number().int(),
});
export type AgentContextLink = z.infer<typeof AgentContextLink>;

export const SkillContextLink = z.object({
  id: z.string().uuid(),
  path: z.string(),
  name: z.string(),
  folder: z.string(),
  category: ContextDocCategory,
  order: z.number().int(),
  enabled: z.boolean(),
  charCount: z.number().int(),
});
export type SkillContextLink = z.infer<typeof SkillContextLink>;

export const AttachContextBody = z.object({
  doc_id: z.string().uuid(),
  order: z.number().int().optional(),
});

export const ReorderContextBody = z.object({
  doc_ids: z.array(z.string().uuid()).max(20),
});

export const AddContextFileBody = z.object({
  path: z.string().min(1),  // relative path; server validates under clone root
});

export const UpdateContextFileBody = z.object({
  content: z.string(),
});
```

### Additions to `server/src/vendor/shared/index.ts`
Add: `export * from './contracts/project-context.js';`

## Backend steps

Strict-mode reminder: if a step contradicts a loaded skill, STOP and report — do not silently pick one.

### B1 — DB schema: `context_docs`, `agent_context`, `skill_context` tables

- **Requirement:** REQ-1, REQ-9, REQ-10, REQ-13, REQ-18
- **Depends on:** `None`
- **File(s):** `server/src/db/schema/project-context.ts` (new), `server/src/db/schema.ts` (extend barrel + schema object)
- **Change:** Create three tables. `context_docs` holds one row per known markdown document (workspace-scoped). `agent_context` and `skill_context` are link tables mirroring the `agent_skills` pattern with an `order` integer column and a check constraint `CHECK (order >= 0 AND order < 20)` per entity (enforcing the max-20 rule at DB level). Generate and commit a Drizzle migration with `pnpm db:generate`.
- **Skills:** `drizzle-orm-patterns`, `postgresql-table-design`
- **Tests:** `server/src/modules/project-context/repository.it.test.ts` — seed `context_docs` rows; assert insert/select/cascade-delete on the three tables.
- **Acceptance:** named integration test passes AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `agent_context` or `skill_context` lacks the check constraint — the 20-doc limit would only be enforced at the API layer.

Schema shape (Drizzle):
```
context_docs: id uuid PK, workspace_id uuid FK→workspaces, path text NOT NULL, name text NOT NULL, folder text NOT NULL DEFAULT '', size int NOT NULL DEFAULT 0, category text enum('spec','docs','insights') NOT NULL DEFAULT 'spec', is_manual boolean NOT NULL DEFAULT false, created_at timestamptz
agent_context: agent_id uuid FK→agents CASCADE, context_doc_id uuid FK→context_docs CASCADE, order int NOT NULL DEFAULT 0, COMPOSITE PK(agent_id, context_doc_id), CHECK(order>=0 AND order<20)
skill_context: skill_id uuid FK→skills CASCADE, context_doc_id uuid FK→context_docs CASCADE, order int NOT NULL DEFAULT 0, COMPOSITE PK(skill_id, context_doc_id), CHECK(order>=0 AND order<20)
```

### B2 — Shared Zod contracts for project-context

- **Requirement:** REQ-1, REQ-4, REQ-5, REQ-7, REQ-9, REQ-10, REQ-12, REQ-13
- **Depends on:** `None`
- **File(s):** `server/src/vendor/shared/contracts/project-context.ts` (new), `server/src/vendor/shared/index.ts` (add export)
- **Change:** Create the contract file as defined in `## Contracts` above. Add the barrel export to `index.ts`.
- **Skills:** `zod`, `typescript-expert`
- **Tests:** No unit test needed — types are validated by `pnpm -C server typecheck` and `pnpm -C client typecheck`.
- **Acceptance:** `pnpm -C server typecheck` and `pnpm -C client typecheck` are clean with the new exports imported.
- **Red-flag check:** Any type exported here duplicates a shape already defined in another contract file (e.g. defining a second `Agent` type).

### B3 — `ProjectContextRepository`: file-list scan, usage query, index-status query

- **Requirement:** REQ-1, REQ-2, REQ-4, REQ-5, REQ-17
- **Depends on:** `B1`, `B2`
- **File(s):** `server/src/modules/project-context/repository.ts` (new)
- **Change:** Implement `ProjectContextRepository` class with methods: `scanAndSync(workspaceId, cloneRoot)` — walks `.devdigest/specs/` with `fs.readdir` recursive, upserts into `context_docs`, returns merged list; `listDocs(workspaceId)` — returns all rows ordered by `folder, name`; `addManualDoc(workspaceId, path, cloneRoot)` — validates `path.resolve(cloneRoot, path)` starts with `cloneRoot` (throws 400 otherwise), upserts row with `is_manual=true`; `getUsage(workspaceId, docId)` — counts `agent_context` rows; `getIndexStatus(workspaceId, repoId)` — queries `code_chunks WHERE source IN ('docs','spec')` for counts and `repoIndexState.updatedAt`.
- **Skills:** `drizzle-orm-patterns`, `security`, `onion-architecture`
- **Tests:** `server/src/modules/project-context/repository.it.test.ts` — seed real `.md` files in a temp dir; assert `scanAndSync` creates rows; seed `agent_context` rows; assert `getUsage` returns `{ agent_count: 2 }`; seed `code_chunks` with `source='spec'`; assert `getIndexStatus` returns correct counts.
- **Acceptance:** integration test passes AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `addManualDoc` does not call `path.resolve` to validate the path — traversal paths would be accepted.

### B4 — `ProjectContextService`: file read/write with atomic write

- **Requirement:** REQ-3, REQ-17
- **Depends on:** `B3`
- **File(s):** `server/src/modules/project-context/service.ts` (new)
- **Change:** Implement `ProjectContextService` with methods: `readFile(workspaceId, relativePath, cloneRoot)` — resolves and validates path, reads file; `writeFile(workspaceId, relativePath, content, cloneRoot)` — validates path, writes to `${path}.tmp` then `fs.rename` atomically; `readFileForRun(relativePath, cloneRoot)` — same validation + read, returns `{ content: string; charCount: number } | null` where null means skip (ENOENT, empty, or error); `truncateForInjection(content)` — truncates at 200 KB and appends `[…truncated to 200 KB]`.
- **Skills:** `security`, `onion-architecture`
- **Tests:** `server/src/modules/project-context/service.test.ts` — mock `fs`; assert atomic write creates `.tmp` then renames; assert `writeFile` returns 400 for path traversal; assert `readFileForRun` returns null on ENOENT without throwing; assert `truncateForInjection` truncates at 200 KB and appends the note.
- **Acceptance:** named unit tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `fs.writeFile` is called directly on the target path instead of writing to `.tmp` first — partial write could corrupt an in-use context document.

### B5 — `AgentContextRepository` and `SkillContextRepository`: attach/detach/reorder

- **Requirement:** REQ-9, REQ-10, REQ-13, REQ-18
- **Depends on:** `B1`, `B2`
- **File(s):** `server/src/modules/project-context/agent-context.repo.ts` (new), `server/src/modules/project-context/skill-context.repo.ts` (new)
- **Change:** Each class mirrors the `agent_skills` repository pattern exactly. `AgentContextRepository` methods: `listForAgent(agentId)` → `AgentContextLink[]` ordered by `order asc`; `attach(agentId, docId, order)` → upsert (throws 422 `context_limit_exceeded` when count would exceed 20); `detach(agentId, docId)`; `reorder(agentId, docIds)` — delete + bulk insert new order sequence (validates all docIds belong to agent). `SkillContextRepository` is identical with `skillId` instead of `agentId`.
- **Skills:** `drizzle-orm-patterns`, `onion-architecture`
- **Tests:** `server/src/modules/project-context/repository.it.test.ts` — assert `attach` at 20 throws 422; assert `reorder` persists new `order` values; assert `detach` removes the row.
- **Acceptance:** named integration tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `reorder` does not validate that all submitted `docIds` belong to the agent — allows reordering other agents' documents.

### B6 — `/context/*` routes: file-list, preview, edit, usage, index-status

- **Requirement:** REQ-1, REQ-2, REQ-3, REQ-4, REQ-5, REQ-17
- **Depends on:** `B3`, `B4`, `B2`
- **File(s):** `server/src/modules/project-context/routes.ts` (new)
- **Change:** Register routes (all workspace-scoped via `getContext()`):
  - `GET /context/files` — calls `scanAndSync` + `listDocs`, returns `ContextDoc[]`.
  - `POST /context/files` — body: `AddContextFileBody`; calls `addManualDoc` (returns 400 on traversal).
  - `GET /context/files/:path/content` — returns file content as `{ content: string }`.
  - `PUT /context/files/:path` — body: `UpdateContextFileBody`; calls `writeFile` (returns 400 on traversal).
  - `GET /context/files/:path/usage` — returns `ContextDocUsage`.
  - `GET /context/index-status` — returns `ContextIndexStatus`.
  - Every route declares `schema.response` via `response-schema` discipline.
- **Skills:** `fastify-best-practices`, `response-schema`, `security`, `onion-architecture`
- **Tests:** `server/src/modules/project-context/routes.it.test.ts` — seed real `.md` file; assert `GET /context/files` returns file row; assert `PUT /context/files/:path` with new content overwrites disk; assert `PUT /context/files/../etc/passwd` returns 400; assert `GET /context/files/:path/usage` returns `{ agent_count: 2 }` after seeding two links.
- **Acceptance:** named integration tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** Any route handler returns a raw Drizzle row containing `workspaceId` in the response body (violates `response-schema` discipline).

### B7 — `/agents/:id/context/*` and `/skills/:id/context/*` routes

- **Requirement:** REQ-7, REQ-9, REQ-10, REQ-12, REQ-13, REQ-18
- **Depends on:** `B5`, `B2`
- **File(s):** `server/src/modules/project-context/routes.ts` (extend from B6)
- **Change:** Add routes:
  - `GET /agents/:id/context` — returns `AgentContextLink[]` for the agent.
  - `POST /agents/:id/context` — body: `AttachContextBody`; calls `attach` (returns 422 on limit exceeded).
  - `DELETE /agents/:id/context/:docId` — calls `detach`.
  - `PUT /agents/:id/context/reorder` — body: `ReorderContextBody`; calls `reorder`.
  - Mirror pattern for `/skills/:id/context/*` using `SkillContextRepository`.
  - All routes workspace-scoped; agent/skill existence verified before link operations (404 if not found).
- **Skills:** `fastify-best-practices`, `response-schema`, `onion-architecture`
- **Tests:** `server/src/modules/project-context/routes.it.test.ts` — assert `POST /agents/:id/context` with 21st doc returns 422 `context_limit_exceeded`; assert `PUT /agents/:id/context/reorder` updates `agent_context.order` in DB; assert `DELETE /agents/:id/context/:docId` removes the link; same coverage for `/skills/:id/context/*`.
- **Acceptance:** named integration tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** Reorder route accepts doc IDs from other workspaces — a workspace-B user could reorder workspace-A's context.

### B8 — Register `project-context` module in `modules/index.ts`

- **Requirement:** REQ-1
- **Depends on:** `B6`, `B7`
- **File(s):** `server/src/modules/index.ts`, `server/src/modules/project-context/AGENTS.md` (new, copy pattern from other modules)
- **Change:** Import the new routes plugin and add it to the `modules` registry object. Add module AGENTS.md following the existing pattern.
- **Skills:** `onion-architecture`
- **Tests:** Covered by `B6`/`B7` integration tests (they hit the live Fastify instance).
- **Acceptance:** `pnpm -C server typecheck` is clean; existing integration tests in other modules still pass.
- **Red-flag check:** Module is imported but not added to the `modules` object — routes are silently unreachable.

### B9 — `collectContextDocs` helper and prompt injection in `run-executor.ts`

- **Requirement:** REQ-14, REQ-15
- **Depends on:** `B5`, `B4`
- **File(s):** `server/src/modules/project-context/collect-context-docs.ts` (new), `server/src/modules/reviews/run-executor.ts` (edit `runOneAgent`)
- **Change:** Create `collectContextDocs(agentId, workspaceId, cloneRoot, agentContextRepo, skillContextRepo, runLog)` → `Promise<{ paths: string[]; contents: string[] }>`. Logic: (1) fetch direct agent context links in `order` asc; (2) for each enabled linked skill (agent_skills order), fetch skill context links; (3) deduplicate by path (direct order wins, then skill-link order then skill_context.order); (4) for each unique path: read via `ProjectContextService.readFileForRun`; skip empty files with log "context: skipped X.md (empty)"; skip unreadable files with warning; apply 200 KB truncation; apply 2 MB total cap (drop lowest-order-last docs when exceeded). Log "context: read X.md (N chars)" per success. In `run-executor.ts`: call `collectContextDocs` before `reviewPullRequest`; pass resulting `contents` as `specs` to `reviewPullRequest`; set `specs_read: paths` on the `RunTrace`.
- **Skills:** `onion-architecture`, `typescript-expert`
- **Tests:** `server/src/modules/reviews/run-executor.it.test.ts` — seed agent with 2 direct docs + 1 skill with 1 overlapping doc path; assert `specs_read` has 2 unique paths (deduplication); assert `GET /runs/:id/trace` returns `specs_read` with the injected paths. Unit test `server/src/modules/project-context/collect-context-docs.test.ts` — mock `readFileForRun` to throw ENOENT; assert warning logged; assert run continues with remaining docs.
- **Acceptance:** named integration and unit tests pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `specs_read` is set to the array of _attempted_ paths instead of _successfully read_ paths — failed/skipped files would appear as injected.

### B10 — Update `ReviewRepository` facade for `specs_read`

- **Requirement:** REQ-15
- **Depends on:** `B9`
- **File(s):** `server/src/modules/reviews/repository/run.repo.ts` (verify `specs_read` persisted), `server/src/modules/reviews/repository.ts` (facade — verify `saveRunTrace` passes `specs_read` through)
- **Change:** `RunTrace.specs_read` is already defined in the shared contract and already serialized by `saveRunTrace` via the `trace` jsonb column. Confirm that `run.repo.ts` stores the full trace object without stripping `specs_read`. If `saveRunTrace` strips unknown keys, add an explicit pass-through. Per the INSIGHT note (2026-11-29): update BOTH `run.repo.ts` AND the facade method `repository.ts` if either touches `specs_read`.
- **Skills:** `drizzle-orm-patterns`, `response-schema`
- **Tests:** Covered by `B9` integration test (`GET /runs/:id/trace` returns `specs_read`).
- **Acceptance:** `GET /runs/:id/trace` integration test from B9 passes AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `specs_read` is stripped at the facade layer — `GET /runs/:id/trace` returns `specs_read: []` even after injection.

## UI steps

Strict-mode reminder: if a step contradicts a loaded skill, STOP and report — do not silently pick one.

### U1 — Shared hooks: `useContextDocs`, `useAgentContext`, `useSkillContext`

- **Requirement:** REQ-1, REQ-7, REQ-9, REQ-10, REQ-12, REQ-13
- **Depends on:** `B2`, `B6`, `B7`
- **File(s):** `client/src/lib/hooks/project-context.ts` (new)
- **Change:** Create TanStack Query hooks: `useContextDocs()` → `GET /context/files`; `useContextIndexStatus()` → `GET /context/index-status`; `useContextFileContent(path)` → `GET /context/files/:path/content`; `useContextFileUsage(path)` → `GET /context/files/:path/usage`; `useUpdateContextFile()` mutation → `PUT /context/files/:path`; `useAddContextFile()` mutation → `POST /context/files`; `useAgentContext(agentId)` → `GET /agents/:id/context`; `useAttachContextDoc(agentId)` mutation → `POST /agents/:id/context`; `useDetachContextDoc(agentId)` mutation → `DELETE /agents/:id/context/:docId`; `useReorderAgentContext(agentId)` mutation → `PUT /agents/:id/context/reorder`; `useSkillContext(skillId)` → `GET /skills/:id/context`; `useAttachSkillContextDoc`, `useDetachSkillContextDoc`, `useReorderSkillContext` matching the agent pattern. Response types from `@devdigest/shared`.
- **Skills:** `react-best-practices`, `typescript-expert`
- **Tests:** No unit test for hooks in isolation (covered by component RTL tests). `pnpm -C client typecheck` must be clean.
- **Acceptance:** `pnpm -C client typecheck` is clean with no hook returning `any`.
- **Red-flag check:** Any hook calls `api.get<any>(...)` instead of using the typed response type from `@devdigest/shared`.

### U2 — `tokenEstimate` utility

- **Requirement:** REQ-11
- **Depends on:** `None`
- **File(s):** `client/src/lib/token-estimate.ts` (new), `client/src/lib/token-estimate.test.ts` (new)
- **Change:** Export `function estimateTokens(docs: { charCount: number }[]): number` — returns `Math.ceil(totalChars / 4)`. Returns 0 when `docs` is empty.
- **Skills:** `typescript-expert`
- **Tests:** `client/src/lib/token-estimate.test.ts` — given docs of known char lengths, assert `estimateTokens` equals `ceil(sum/4)`; assert empty array returns 0 (EC-3).
- **Acceptance:** `estimateTokens` unit test passes AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** Utility uses `Math.round` instead of `Math.ceil` — produces different results on fractional values.

### U3 — `ProjectContextPage`: file-list panel + right panel (Preview/Edit tabs) + index status footer

- **Requirement:** REQ-1, REQ-2, REQ-3, REQ-4, REQ-5, REQ-6
- **Depends on:** `U1`, `B6`
- **File(s):** `client/src/app/context/page.tsx` (new), `client/src/app/context/_components/ProjectContextPage/ProjectContextPage.tsx` (new), `client/src/app/context/_components/ProjectContextPage/ProjectContextPage.test.tsx` (new)
- **Change:** Page component with two columns: left = file-list panel (grouped by folder, toolbar with + and refresh buttons, index status footer); right = selected-file panel with Preview/Edit `role="tablist"` tabs (NFR-8), "Used by N agents" badge, Edit textarea with "Large file" warning for >200 KB files (EC-10), Save button that calls `useUpdateContextFile`. Refresh calls `useContextDocs` refetch. Preview tab renders markdown via a sandboxed markdown renderer. Add `/context` route to the left-nav component (`client/src/components/app-shell/`).
- **Skills:** `next-best-practices`, `react-best-practices`, `react-code-structure`
- **Tests:** `ProjectContextPage.test.tsx` — render with mock file list (some from `.devdigest/specs/`, one manually added); assert folder group headings and file rows are present (AC-1); click refresh; assert `GET /context/files` refetch triggered (AC-2); click file row; assert Preview tab renders; click Edit tab; assert textarea value equals raw content (AC-3).
- **Acceptance:** named RTL tests pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** Tab switcher uses `<div onClick>` instead of `role="tablist"` / `role="tab"` — fails NFR-8 accessibility check.

### U4 — Inline preview modal (shared)

- **Requirement:** REQ-6
- **Depends on:** `U3`
- **File(s):** `client/src/components/ContextDocPreviewModal/ContextDocPreviewModal.tsx` (new), `client/src/components/ContextDocPreviewModal/ContextDocPreviewModal.test.tsx` (new)
- **Change:** A reusable modal/dialog component (use existing shadcn `Dialog` or Radix primitive already in the client library) that accepts `{ path: string; onClose: () => void }`. On mount it calls `useContextFileContent(path)` and renders the markdown as HTML inside the dialog. Dialog has `role="dialog"`, accessible name, focus trap on open, focus returns to trigger button on close, Escape closes it (NFR-9).
- **Skills:** `react-best-practices`, `react-testing-library`
- **Tests:** `ContextDocPreviewModal.test.tsx` — render modal; assert `role="dialog"` present with accessible name; assert markdown content rendered; assert Preview button click opens modal; assert modal visible in DOM; assert page route has not changed (AC-6).
- **Acceptance:** named RTL test passes AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** Modal does not trap focus — Tab key escapes the dialog (fails NFR-9).

### U5 — `AgentContextTab` component

- **Requirement:** REQ-7, REQ-8, REQ-9, REQ-10, REQ-11
- **Depends on:** `U1`, `U2`, `U4`, `B7`
- **File(s):** `client/src/app/agents/[id]/_components/AgentContextTab/AgentContextTab.tsx` (new), `client/src/app/agents/[id]/_components/AgentContextTab/AgentContextTab.test.tsx` (new)
- **Change:** Rendered inside the existing agent editor's tab panel (add "Context" tab alongside existing tabs). Shows header "Project context X of Y attached" (AC-7), subtitle (AC-14), filter text box, scrollable list of `AgentContextRow` items (each: drag handle with `aria-label`, checkbox, filename, folder tag, category badge, Preview button), token estimate footer (AC-12), footer note (AC-13). Checkbox toggle calls `useAttachContextDoc`/`useDetachContextDoc` with optimistic update + revert on error + toast on error (EC-12). Drag-and-drop calls `useReorderAgentContext` with optimistic update + revert on error + toast on error (EC-11). Keyboard reorder via arrow keys on drag handle (NFR-7). Filter box is client-side substring match only.
- **Skills:** `react-best-practices`, `react-code-structure`, `react-testing-library`
- **Tests:** `AgentContextTab.test.tsx` — mock 7 docs, 2 attached; assert header "2 of 7 attached" (AC-7); assert drag handle element, checkbox, filename, folder tag, Preview button in each row (AC-8); click unchecked checkbox; assert mock POST called with correct body; assert checkbox checked (AC-9); click checked checkbox; assert mock DELETE called; assert checkbox unchecked (AC-10); assert footer note text (AC-13); assert subtitle text (AC-14).
- **Acceptance:** named RTL tests pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** Token estimate recalculation fires a `useEffect` with debounce — violates NFR-3 (must be synchronous within one render cycle).

### U6 — `SkillContextTab` component

- **Requirement:** REQ-12, REQ-13
- **Depends on:** `U1`, `U4`, `B7`
- **File(s):** `client/src/app/skills/[id]/_components/SkillContextTab/SkillContextTab.tsx` (new), `client/src/app/skills/[id]/_components/SkillContextTab/SkillContextTab.test.tsx` (new)
- **Change:** Rendered inside the existing skill editor's tab panel (add "Context" tab). Shows header "Project context X attached" (AC-15), subtitle "Any agent using this skill inherits these documents." (AC-18), filter text box, scrollable list of rows (drag handle, checkbox, filename, folder tag, Preview button), and a SERIALIZES AS block (AC-19) showing `## Project specifications\n- path/to/doc.md\n...` derived from the currently-attached sorted list. SERIALIZES AS block updates dynamically on attachment/reorder changes. Drag-and-drop calls `useReorderSkillContext` with optimistic update + revert + toast on error (EC-14). Checkbox toggle calls attach/detach mutations.
- **Skills:** `react-best-practices`, `react-code-structure`, `react-testing-library`
- **Tests:** `SkillContextTab.test.tsx` — mock 1 attached doc; assert header "1 attached" (AC-15); assert drag handle element in row (AC-16); assert subtitle text (AC-18); attach one doc at `specs/public-api.md`; assert SERIALIZES AS block contains `## Project specifications\n- specs/public-api.md` (AC-19).
- **Acceptance:** named RTL tests pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** SERIALIZES AS block is static (computed once on mount) — it does not update when attachments change (violates AC-19 dynamic update requirement).

### U7 — Run detail panel: Prompt Assembly "Project context" row + Configuration "Specs read" row

- **Requirement:** REQ-16
- **Depends on:** `B9`, `B10`
- **File(s):** `client/src/app/_components/RunDetailPanel/PromptAssembly.tsx` (edit), `client/src/app/_components/RunDetailPanel/PromptAssembly.test.tsx` (edit or new)
- **Change:** In the Prompt Assembly section, add an expandable row "Project context — attached specs (untrusted)" that is collapsed by default and reveals `assembly.specs` text when expanded (only rendered when `assembly.specs` is non-null). In the Configuration section, add a "Specs read" row that lists the paths from `run_trace.specs_read` as space-separated tokens (only rendered when `specs_read.length > 0`).
- **Skills:** `react-best-practices`, `react-testing-library`
- **Tests:** `PromptAssembly.test.tsx` — render with `assembly.specs` populated; assert expandable row label is present; assert collapsed by default (AC-25); render run detail with `specs_read: ['specs/a.md','specs/b.md']`; assert "Specs read" label and both paths visible (AC-26).
- **Acceptance:** named RTL tests pass AND `pnpm -C client typecheck` is clean.
- **Red-flag check:** "Specs read" row is rendered unconditionally even when `specs_read` is `[]` — shows an empty row on every historical run.

## Skills to invoke

- Backend: `drizzle-orm-patterns`, `postgresql-table-design`, `zod`, `typescript-expert`, `onion-architecture`, `fastify-best-practices`, `response-schema`, `security`
- UI: `react-best-practices`, `react-code-structure`, `react-testing-library`, `next-best-practices`, `typescript-expert`

## Shared-file rules

- Backend implementer owns `server/src/vendor/shared/**`. The UI implementer reads and imports from `@devdigest/shared` (via `client/src/vendor/`) but never edits the source under `server/src/vendor/shared/`.
- Neither implementer touches root `package.json` or `pnpm-lock.yaml`. If a new npm dependency is needed (e.g. a markdown renderer for the client), the implementer MUST stop and flag it rather than silently installing.
- `reviewer-core/` has no changes in this plan. If a step appears to require editing `reviewer-core/src/prompt.ts`, stop and report — `assemblePrompt` already handles the `specs` slot correctly and needs no changes.

## Validation

Self-verify (implementer runs per step):
- Backend step → `pnpm -C server typecheck` + `pnpm -C server test <path>` (or `test:it <path>` for DB-backed).
- UI step → `pnpm -C client typecheck` + `pnpm -C client test <path>`.

Final verify (implementer runs once, before reporting):
- Backend: `pnpm -C server lint && pnpm -C server test` (+ `pnpm -C server test:it` for all integration tests added).
- UI: `pnpm -C client lint && pnpm -C client test`.

## Open questions

1. **Skill context inheritance deduplication secondary order (spec open question):** When documents are inherited from multiple skills, the tie-breaking order is: skill-link order first, then `skill_context.order` within each skill (as specified in AC-20). The spec flags this for confirmation before run-executor implementation. Implementer B9 must confirm this interpretation with the product owner before writing `collectContextDocs`. Default: use the stated order (skill-link order → `skill_context.order`).

2. **Manually-added file path UX (spec open question):** The spec does not constrain the picker UI for the "add individual file" (+) toolbar action. The plan assumes a free-text path input validated server-side. If product wants a file-browser modal, that is an additional UI step not covered here — implementer U3 should use a simple text input and flag for product review.

3. **`repoId` scope for `getIndexStatus`:** The `/context/index-status` route needs a `repoId` to query `repoIndexState.updatedAt`. The workspace may have multiple repos. The plan assumes the route accepts an optional `?repoId` query param and returns aggregate stats across all repos when omitted. Implementer B6 must confirm the query scope before writing the route.

4. **Existing `client/src/app/agents/[id]/` tab structure:** The plan assumes the agent editor already has a tabbed layout and the "Context" tab can be added alongside existing tabs. Implementer U5 must read the existing `[id]/page.tsx` and `_components/` structure before adding the new tab to avoid restructuring.

5. **`cloneRoot` availability in `run-executor.ts`:** The plan assumes the repo clone root path is accessible from the `repo` row passed to `runOneAgent`. Implementer B9 must verify that `repo.clonePath` (or equivalent field) exists on the `repos` row before writing `collectContextDocs`.
