# Fix round 1 — pr-brief

## Findings to fix

- **C-1** `server/src/modules/reviews/brief-extractor.ts:229` — `resolveCloneRoot(input.pull.id)` passes PR id where workspace id is expected; query silently returns no rows and falls back to wrong clone dir. Fix: pass `input.workspaceId` as first argument.
- **M-1** `server/src/modules/reviews/run-executor.ts:14` — direct import from `../project-context/collect-context-docs.js` violates onion rule (cross-module calls go through container). Fix: expose `collectContextDocs` as `container.contextService.collectForRun(workspaceId)` and update `run-executor.ts` to call via container.

## Backend fix steps

### BF1 — Fix wrong argument to `resolveCloneRoot` in `BriefExtractor`
- **File(s):** `server/src/modules/reviews/brief-extractor.ts`
- **Fix:** Change line ~229 from `resolveCloneRoot(input.pull.id)` to `resolveCloneRoot(input.workspaceId)`. Confirm `BriefExtractorInput` has a `workspaceId: string` field; add it if missing and update callers in `service.ts`.
- **Skill:** `onion-architecture`, `typescript-expert`

### BF2 — Move `collectContextDocs` cross-module call through container
- **File(s):** `server/src/modules/project-context/service.ts`, `server/src/platform/container.ts`, `server/src/modules/reviews/run-executor.ts`
- **Fix:** Add a `collectForRun(workspaceId: string): Promise<string>` method to `ProjectContextService` that wraps `collectContextDocs`. Expose it via `container.contextService`. Replace the direct import in `run-executor.ts` with `container.contextService.collectForRun(workspaceId)`.
- **Skill:** `onion-architecture`, `typescript-expert`
