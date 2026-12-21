# Spec: Project Context
Spec ID: SPEC-project-context-2026-12-21-2315
Status: draft
Supersedes: docs/specs/project-context/SPEC-project-context-2026-12-21-2301.md

## Problem & user

Developers using DevDigest's AI review agents today have no way to give those agents domain knowledge — API contracts, security baselines, architecture decisions — that lives in the project repository. Without that context the agents produce generic findings that miss project-specific violations. The Project Context feature lets users attach named markdown documents to agents and skills; at run time those documents are injected verbatim into the prompt under a guarded untrusted block so the reviewer can cite them as evidence.

## Goals / Non-goals

**Goals:**
- Provide a Project Context browsing page (file list, inline preview/edit panel, usage counts, index status).
- Let users attach/detach context documents to individual agents (ordered by drag handle, toggleable) and to individual skills (ordered by drag handle, toggleable, with inheritance notice).
- Inject attached documents into every agent run prompt under `## Project context`, each wrapped by `wrapUntrusted`.
- Surface injected documents in the run detail panel (Prompt Assembly expandable row + Configuration "Specs read" row + run log).
- Display real-time token estimates per document on the attachment UI.
- Scan `.devdigest/specs/` as the hardcoded root for automatic file discovery; allow users to manually add individual files from elsewhere in the repo.

**Non-goals:**
- Semantic / vector search across document content (that is repo-intel's `code_chunks` pipeline).
- Automatic document discovery from arbitrary file-system paths outside `.devdigest/specs/` (configured extra scan roots are out of scope for this milestone).
- Auto-reindex on file-system change (polling/watcher is out of scope for this milestone).
- Multi-workspace document isolation beyond the existing workspace-scoped query pattern.
- Rich document editor (only a basic markdown edit textarea is required; no WYSIWYG).
- Git commit on document save (save overwrites the file on disk only; no VCS operation).

## User stories

- **US-1:** As a DevDigest user, I want to browse all project markdown documents in one place so that I can understand what context is available to agents.
- **US-2:** As a DevDigest user, I want to preview and edit each document and see how many agents use it so that I can keep context documents accurate.
- **US-3:** As an agent author, I want to attach project context documents to an agent (ordered, toggleable) so that the agent's reviews reference project-specific rules.
- **US-4:** As an agent author, I want to see a live token estimate for the attached documents so that I can keep the prompt within budget.
- **US-5:** As a skill author, I want to attach project context documents to a skill (ordered, toggleable) so that any agent using that skill automatically inherits those documents.
- **US-6:** As a skill author, I want to preview the exact markdown that will be injected via a "SERIALIZES AS" block so that I know what the agent will receive.
- **US-7:** As a reviewer, I want agent runs to inject attached documents as an untrusted block into the prompt so that the agent can cite project-specific rules as evidence.
- **US-8:** As a reviewer, I want to see which documents were injected in the run detail panel so that I can audit the review context.

## Acceptance criteria (EARS)

> Triggers are written in Ukrainian; `(shall)` marks an obligation.
> Each criterion carries a `[US-N]` trace and a `_Verify:` hint.
> EARS patterns: Ubiquitous · `КОЛИ` (event) · `ПОКИ` (state) · `ЯКЩО…ТОДІ` (unwanted) · `ДЕ` (optional feature)

### Project Context page

- **AC-1** [US-1] `КОЛИ` the user navigates to the Project Context page (left nav → "Project Context"), the system (shall) display a file-list panel showing all `.md` files found by scanning `.devdigest/specs/` (hardcoded root) plus any individual files the user has manually added from elsewhere in the repo, grouped by folder.  
  _Verify: RTL test: `client/src/app/_components/ProjectContextPage/ProjectContextPage.test.tsx` — render with mock file list (some from `.devdigest/specs/`, one manually added); assert folder group headings and file rows are present._

- **AC-2** [US-1] The system (shall) show toolbar actions: add individual file (+), create folder, upload, and refresh; the refresh action (shall) trigger a re-scan of `.devdigest/specs/` and merge with the persisted list of manually-added files.  
  _Verify: RTL test: same file — click refresh button; assert `GET /context/files` refetch is triggered._

- **AC-3** [US-2] `КОЛИ` the user selects a file in the list, the system (shall) render the document content in a right panel with Preview and Edit tabs; the Edit tab (shall) provide a textarea pre-filled with the raw markdown; saving the edit (shall) call `PUT /context/files/:path` which overwrites the file on disk in the repo clone directory (no git commit is performed).  
  _Verify: RTL test: click file row; assert Preview tab renders markdown; click Edit tab; assert textarea value equals raw content. Integration test: `server/src/modules/project-context/routes.it.test.ts` — seed a real `.md` file; `PUT /context/files/:path` with new content; assert file on disk is overwritten._

- **AC-4** [US-2] The system (shall) display a "Used by N agents" badge on the selected document's right panel, where N is the count of agents that have that document attached (regardless of enabled/disabled state).  
  _Verify: integration test: `server/src/modules/project-context/routes.it.test.ts` — seed two agent-context links for the same doc; assert `GET /context/files/:path/usage` returns `{ agent_count: 2 }`._

- **AC-5** [US-1] The system (shall) display an index status footer in the file-list panel: "Indexed: N files · M chunks · last Xm ago", sourced from the `code_chunks` table count where `source IN ('docs','spec')` and `repoIndexState.updatedAt`.  
  _Verify: integration test: seed `code_chunks` rows with `source='spec'`; assert `GET /context/index-status` returns correct `files_count`, `chunks_count`, and `last_indexed_at`._

- **AC-6** [US-2] `КОЛИ` the user clicks the Preview button on any document row (in the Project Context page, Agent Context tab, or Skill Context tab), the system (shall) open an inline modal/popover showing the document markdown rendered as HTML; the user (shall) not be navigated away from the current page.  
  _Verify: RTL test: click Preview button; assert modal/popover is visible in the DOM with rendered markdown; assert page-level route has not changed._

### Agent Context tab

- **AC-7** [US-3] `КОЛИ` the user opens an agent's Context tab, the system (shall) display a header "Project context X of Y attached" where X = enabled-and-attached count and Y = total available document count, plus a filter text box.  
  _Verify: RTL test: `client/src/app/_components/AgentContextTab/AgentContextTab.test.tsx` — mock 7 documents, 2 attached; assert header text "2 of 7 attached"._

- **AC-8** [US-3] The system (shall) render each document row with: a drag handle, a toggle checkbox (checked = attached), filename, folder tag, category badge (specs / docs / insights), and a Preview button.  
  _Verify: RTL test: assert each row contains drag handle element, checkbox, filename text, folder tag, and "Preview" button._

- **AC-9** [US-3] `КОЛИ` the user toggles a document's checkbox ON, the system (shall) call `POST /agents/:id/context` with the document path and next order value, and optimistically update the UI to show the document as attached.  
  _Verify: RTL test: click unchecked row checkbox; assert mock API called with correct body; assert checkbox shows checked state._

- **AC-10** [US-3] `КОЛИ` the user toggles a document's checkbox OFF, the system (shall) call `DELETE /agents/:id/context/:docId` and optimistically update the UI to show the document as detached.  
  _Verify: RTL test: click checked row checkbox; assert mock DELETE called; assert checkbox shows unchecked state._

- **AC-11** [US-3] `КОЛИ` the user drags a document row to a new position in the Agent Context tab, the system (shall) call `PUT /agents/:id/context/reorder` with the full ordered list of attached document IDs, and re-render rows in the new order; the `order` column in `agent_context` (shall) be persisted with the new sequence.  
  _Verify: RTL test with drag-and-drop mock; assert reorder API called with updated order array. Integration test: assert `agent_context.order` values in DB match new sequence._

- **AC-12** [US-4] The system (shall) display a token estimate footer "≈ N tokens" that is recomputed whenever the set of attached documents changes; the estimate (shall) use the formula `ceil(total_chars / 4)` where `total_chars` is the sum of character lengths of all currently-attached documents.  
  _Verify: unit test: `client/src/lib/token-estimate.test.ts` — given docs of known char lengths, assert estimate equals `ceil(sum/4)`._

- **AC-13** [US-3] The system (shall) display a footer note: "Injected as an untrusted block (`## Project context`) into every run."  
  _Verify: RTL test: assert footer note text is present._

- **AC-14** [US-3] The system (shall) display a subtitle: "Order matters — earlier docs appear earlier in the assembled `## Project context` block. Toggle to attach."  
  _Verify: RTL test: assert subtitle text is present._

### Skill Context tab

- **AC-15** [US-5] `КОЛИ` the user opens a skill's Context tab, the system (shall) display a header "Project context X attached" where X = attached count, and a filter text box.  
  _Verify: RTL test: `client/src/app/_components/SkillContextTab/SkillContextTab.test.tsx` — mock 1 attached doc; assert header text "1 attached"._

- **AC-16** [US-5] The system (shall) render each document row with: a drag handle, an attach/detach checkbox, filename, folder tag, and a Preview button; ordering (shall) be persisted via `skill_context.order` on drag-and-drop reorder, using the same pattern as Agent Context (AC-11).  
  _Verify: RTL test: assert drag handle element is present in each row. Integration test: assert `skill_context.order` values in DB match new sequence after reorder._

- **AC-17** [US-5] `КОЛИ` the user drags a document row to a new position in the Skill Context tab, the system (shall) call `PUT /skills/:id/context/reorder` with the full ordered list of attached document IDs and persist the new `skill_context.order` values.  
  _Verify: RTL test with drag-and-drop mock; assert reorder API called with updated order array. Integration test: assert DB `skill_context.order` reflects new sequence._

- **AC-18** [US-5] The system (shall) display a subtitle: "Any agent using this skill inherits these documents."  
  _Verify: RTL test: assert subtitle text is present._

- **AC-19** [US-6] The system (shall) display a "SERIALIZES AS" block showing the exact markdown that will be injected, headed "## Project specifications", listing attached document paths in order; the block (shall) update dynamically when the attachment set or order changes.  
  _Verify: RTL test: attach one doc at `specs/public-api.md`; assert SERIALIZES AS block contains "## Project specifications\n- specs/public-api.md"._

### Prompt injection at run time

- **AC-20** [US-7] `КОЛИ` an agent run executes, the system (shall) collect attached documents in order: (1) documents directly attached to the agent (ordered by `agent_context.order`), deduplicated with (2) documents inherited from the agent's enabled skills (in skill-link order, then `skill_context.order` within each skill).  
  _Verify: integration test: `server/src/modules/reviews/run-executor.it.test.ts` — seed agent with 2 direct docs + 1 skill with 1 overlapping doc; assert `specs_read` has 2 unique paths._

- **AC-21** [US-7] The system (shall) read each attached document's full text from disk using its stored relative path resolved against the workspace's repo clone path.  
  _Verify: integration test: seed a real `.md` file on disk; assert file content appears in assembled prompt._

- **AC-22** [US-7] `ЯКЩО` a document file cannot be read (not found, permission error), `ТОДІ` the system (shall) log a warning to the run log, skip that document, and continue the run without failing.  
  _Verify: unit test: mock `fs.readFile` to throw ENOENT; assert warning logged; assert run continues with remaining docs._

- **AC-23** [US-7] The system (shall) inject assembled document content into the prompt under the `## Project context` heading, each document individually wrapped by `wrapUntrusted('spec-N', content)`, via the existing `assemblePrompt` `specs` slot.  
  _Verify: unit test: `reviewer-core/src/prompt.test.ts` — pass `specs: ['aaa','bbb']`; assert assembled user message contains `## Project context` with two `<untrusted source="spec-0">` and `<untrusted source="spec-1">` blocks._

- **AC-24** [US-7] The system (shall) set `RunTrace.specs_read` to the array of document paths (relative) that were successfully read and injected, in injection order.  
  _Verify: integration test: assert `GET /runs/:id/trace` returns `specs_read: ['specs/security-baseline.md', 'specs/public-api.md']` matching the injected set._

### Run detail panel

- **AC-25** [US-8] `КОЛИ` the user views the Prompt Assembly section of an agent run detail, the system (shall) render a row "Project context — attached specs (untrusted)" that is expandable to show the exact text injected.  
  _Verify: RTL test: `client/src/app/_components/RunDetailPanel/PromptAssembly.test.tsx` — render with `assembly.specs` populated; assert expandable row label and collapsed-by-default state._

- **AC-26** [US-8] `КОЛИ` the user views the Configuration section of an agent run detail, the system (shall) render a "Specs read" row listing the paths from `RunTrace.specs_read` as space-separated tokens.  
  _Verify: RTL test: render run detail with `specs_read: ['specs/a.md','specs/b.md']`; assert "Specs read" label and both paths visible._

- **AC-27** [US-8] The system (shall) include one log entry per document read during prompt assembly in the run's live log and persisted trace log, in the format: "context: read specs/X.md (N chars)".  
  _Verify: integration test: assert run trace `log` array contains entries matching the format for each injected document._

## Edge cases

> Each entry references the AC it refines. Format: condition → expected behavior.

- **EC-1** [AC-1] No `.devdigest/specs/` folder exists in the cloned repo and no manual files have been added → file list is empty; no error; toolbar shows "0 files".
- **EC-2** [AC-1] A `.md` file name exceeds 255 chars → file is listed with a truncated display name; full path stored verbatim (no DB index on filename).
- **EC-3** [AC-12] All attached documents are detached → token estimate shows "≈ 0 tokens".
- **EC-4** [AC-20] An agent has no directly-attached documents and no skills with context docs → `specs_read` is `[]`; `PromptAssembly.specs` is `null`; `## Project context` section is omitted from the prompt.
- **EC-5** [AC-20] The same document path appears in both the agent's direct attachments and an inherited skill → deduplicated to one copy; the direct-attachment order wins (direct attachments precede inherited).
- **EC-6** [AC-21] A document is 0 bytes (empty file) → file is skipped; logged as "context: skipped specs/X.md (empty)"; no empty `<untrusted>` block in the prompt.
- **EC-7** [AC-22] Document file read fails mid-run after the LLM call has started → because docs are read before the LLM call, this scenario reduces to AC-22 (pre-call skip).
- **EC-8** [AC-23] A document's content contains the literal string `</untrusted>` → `wrapUntrusted` already replaces it with `<\/untrusted>` (see `reviewer-core/src/prompt.ts:32`); no additional handling needed.
- **EC-9** [AC-5] Index status has never run (no `code_chunks` rows with `source IN ('docs','spec')`) → footer shows "Indexed: 0 files · 0 chunks · never".
- **EC-10** [AC-3] A document larger than 200 KB is opened in the Edit tab → textarea is rendered; no server truncation on the edit path; a warning badge "Large file — edits may be slow" is shown above the textarea.
- **EC-11** [AC-11] Reorder API call fails (network error) → optimistic UI reverts to previous order; toast error shown. Same behavior applies to Skill Context tab reorder (AC-17).
- **EC-12** [AC-9] Attach API call fails → optimistic update reverts; toast error shown.
- **EC-13** [AC-3] `PUT /context/files/:path` is called for a path outside the repo clone root → server returns 400; file on disk is not modified.
- **EC-14** [AC-16] Skill context reorder API call fails → optimistic UI reverts to previous order; toast error shown.

## Non-functional requirements

> Provide concrete, measurable bounds. Vague NFRs ("should be fast") are not accepted.

- **NFR-1 (Performance):** `GET /context/files` (file-list scan of `.devdigest/specs/`) (shall) complete in p95 ≤ 500 ms for repos containing ≤ 500 markdown files; file content is not read during listing — only metadata (path, size, mtime).
- **NFR-2 (Performance):** Document text read at run time (all attached docs combined) (shall) add ≤ 100 ms to the run's pre-LLM-call wall time for a typical set of ≤ 10 docs totalling ≤ 500 KB.
- **NFR-3 (Performance):** Token estimate recalculation in the browser (shall) complete synchronously within one render cycle (< 16 ms) for ≤ 50 attached documents; no debounce required.
- **NFR-4 (Security):** Every document path returned by `GET /context/files` and stored in `agent_context.path` / `skill_context.path` (shall) be validated server-side to be a relative path under the repo's clone directory; requests for paths that resolve outside the clone root (path traversal) (shall) return 400.
- **NFR-5 (Security):** Document content injected into the prompt (shall) always pass through `wrapUntrusted`; it is never appended to the system message. The existing `INJECTION_GUARD` on every system prompt provides second-line defence.
- **NFR-6 (Security):** `GET /context/files` and all `/context/*` routes (shall) be workspace-scoped via `getContext()`; a workspace ID mismatch (shall) return 404.
- **NFR-7 (Accessibility):** The Agent Context tab and Skill Context tab drag-handle rows (shall) support keyboard reordering via arrow keys; focus (shall) remain on the dragged row after the move; all interactive controls (checkboxes, buttons) (shall) have visible focus rings and aria-labels (WCAG 2.1 AA).
- **NFR-8 (Accessibility):** The Preview/Edit tab switcher on the Project Context page (shall) use `role="tablist"` / `role="tab"` / `role="tabpanel"` with correct `aria-selected` and `aria-controls` attributes.
- **NFR-9 (Accessibility):** The inline preview modal/popover (AC-6) (shall) trap focus while open and restore focus to the triggering Preview button on close; it (shall) have `role="dialog"` and an accessible name.
- **NFR-10 (Reliability):** Document read failures at run time (shall) never propagate to the outer run; each file read is wrapped in a try/catch that logs and skips (AC-22). The run proceeds and may still produce findings from other prompt sections.
- **NFR-11 (Reliability):** `PUT /context/files/:path` (disk overwrite) (shall) write to a temp file and rename atomically; partial writes (shall) not corrupt the target file.
- **NFR-12 (Data limits):** A single document (shall) be capped at 200 KB before injection; content beyond that limit (shall) be truncated with a trailing note `[…truncated to 200 KB]`; the truncation (shall) be logged in the run log.
- **NFR-13 (Data limits):** The total injected `## Project context` block (all docs combined) (shall) be capped at 2 MB of raw text before the LLM call; excess documents (lowest order last) are dropped and logged.
- **NFR-14 (Data limits):** `agent_context` and `skill_context` link tables (shall) enforce a max of 20 attached documents per agent and 20 per skill at the DB constraint level (check constraint); the API (shall) return 422 with `code: "context_limit_exceeded"` when exceeded.

## Inputs and provenance

| Input | Source | Trusted? | Validation |
|-------|--------|----------|------------|
| Document path (`agent_context.path`, `skill_context.path`) | User selects from server-scanned file list | No | Server validates relative path; rejects traversal outside clone root (NFR-4) |
| Manually-added individual file path | User input via "add" toolbar action | No | Server validates relative path under clone root (NFR-4); stored in `context_docs` table alongside auto-scanned paths |
| Document file content (at run time) | Disk read from repo clone path | No | Wrapped by `wrapUntrusted`; capped at 200 KB (NFR-12); content never touches system message |
| Filter box text (Agent/Skill Context tabs) | User input, browser only | No | Client-side substring filter only; never sent to server |
| Edit tab textarea content | User input | No | Sent as `PUT /context/files/:path` body; server validates path (NFR-4); written to disk verbatim, no sanitization (markdown is data) |
| Index status timestamps | DB `repoIndexState.updatedAt` | Yes | No validation required; server-generated |
| `agent_context.order` / `skill_context.order` (reorder payload) | User drag-and-drop | No | Server validates all IDs belong to the agent/skill + workspace before writing; `order` values are server-assigned as 0…N-1 |

## Untrusted inputs

- **Document file content:** Read from disk at agent run time. The content may contain adversarial text crafted by a repository contributor. It is treated as untrusted data: wrapped by `wrapUntrusted('spec-N', content)` before assembly; the `INJECTION_GUARD` on the system prompt instructs the model to treat `<untrusted>` blocks as data only. Content is never appended to the system message. No keyword scanning is applied — a denylist only catches one phrasing.
- **Document paths from the file-system scanner:** Paths are returned from a server-side directory walk of `.devdigest/specs/`. A symlink or path with `..` components could traverse outside the clone root. All paths are resolved with `path.resolve()` and checked against the repo clone root before storage and before disk reads (NFR-4).
- **Manually-added file paths:** User supplies a path string when clicking the "add individual file" toolbar action. Same `path.resolve()` guard applies; server rejects any path resolving outside the clone root with 400.
- **Edit tab textarea:** A user-supplied string submitted as the new content of a document. Stored verbatim — no sanitization — because markdown must be preserved. It is never executed or rendered server-side; on the client it is rendered via a sandboxed markdown renderer inside the inline preview modal.
- **Skill serialization preview text:** Computed client-side from stored attachment metadata. Not user-editable directly; not sent to the server.

## Recommendations

- **Reuse the `agent_skills` link-table pattern for `agent_context` and `skill_context`.** The `agent_skills` table uses `(agent_id, skill_id, order)` with a composite PK. An `agent_context` table of `(agent_id, context_doc_id, order)` and a `skill_context` table of `(skill_id, context_doc_id, order)` follow the same pattern exactly — the same repository and service patterns apply without new abstractions. Both tables now require an `order` column.
- **Reuse `code_chunks.source` enum for category badges.** The DB already has `source text enum('code','docs','spec')` on `code_chunks`. The UI category badge (specs / docs / insights) can be derived from the folder name at display time rather than stored separately — avoids a new column and stays consistent with the existing enum.
- **Populate `specs_read` in `run-executor.ts`.** `RunTrace.specs_read` already exists as `z.array(z.string())` in `contracts/trace.ts` and is currently always set to `[]` in `run-executor.ts:360`. The implementation only needs to set it to the array of paths passed to `assemblePrompt`. No schema migration needed.
- **Extend `PromptAssembly.specs` — no migration.** The `specs` nullable-string slot already exists in both `contracts/trace.ts:PromptAssembly` and `assemblePrompt`. The implementer only needs to pass the `specs` array to `reviewPullRequest` / `assemblePrompt` — the assembly and wrapping logic is already in place.
- **Token estimate formula.** The backend stores char counts in `code_chunks.content`; the client-side estimate `ceil(total_chars / 4)` is consistent with the rough 1 token ≈ 4 chars heuristic used elsewhere in the codebase. Exact tiktoken counting is not required for this display-only estimate.
- **File indexing status.** The `repoIndexState` table already tracks `updatedAt` for the per-repo index. For the Project Context footer, query `COUNT(DISTINCT path)` from `code_chunks WHERE source IN ('docs','spec')` and the most recent `repoIndexState.updatedAt` — this avoids a new table.
- **`ReviewRepository` facade pattern.** Per `modules/reviews INSIGHT 2026-11-29`: when adding `specs_read` population to `completeAgentRun` or `saveRunTrace`, update BOTH the low-level function in `run.repo.ts` AND the facade method in `repository.ts`.
- **Atomic disk write for `PUT /context/files/:path`.** Write to a `.tmp` sibling file first, then `fs.rename()` to the target path. `rename` is atomic on POSIX filesystems within the same mount, preventing partial writes from corrupting an in-use context document.
- **Inline preview modal.** Use an existing modal/dialog primitive (e.g. shadcn `Dialog` or Radix `Popover`) already present in the client component library to avoid adding a new dependency. This also gives focus-trap and `Escape`-to-close behavior for free, satisfying NFR-9.

## Traceability matrix

| User story | Acceptance criteria | Edge cases |
|------------|--------------------|-----------:|
| US-1 | AC-1, AC-2, AC-5 | EC-1, EC-2, EC-9 |
| US-2 | AC-3, AC-4, AC-6 | EC-10, EC-13 |
| US-3 | AC-7, AC-8, AC-9, AC-10, AC-11, AC-13, AC-14 | EC-11, EC-12 |
| US-4 | AC-12 | EC-3 |
| US-5 | AC-15, AC-16, AC-17, AC-18 | EC-14 |
| US-6 | AC-19 | — |
| US-7 | AC-20, AC-21, AC-22, AC-23, AC-24 | EC-4, EC-5, EC-6, EC-7, EC-8 |
| US-8 | AC-25, AC-26, AC-27 | — |

## Open questions

- [ ] **Skill context inheritance deduplication secondary order:** AC-20 specifies direct-attachment order wins over inherited-skill order. When documents are inherited from multiple skills, the tie-breaking order is: skill-link order, then `skill_context.order` within each skill. Should this be confirmed or adjusted? — Owner: eng — Target: before run-executor implementation.
- [ ] **Manually-added file path UX:** When the user clicks "add individual file" (+) in the toolbar, what picker is shown — a free-text path input, a file browser modal, or something else? The current spec assumes server-side path validation but does not constrain the picker UI. — Owner: product — Target: before Project Context page UI implementation.
