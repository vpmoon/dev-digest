# server/src/modules/project-context/
← Parent: [../CLAUDE.md](../CLAUDE.md) · [../../../../CLAUDE.md](../../../../CLAUDE.md)

## Purpose
Project context — lets users attach named markdown documents (from `.devdigest/specs/` or manually added) to agents and skills. Injected as untrusted blocks into the prompt at run time; paths are audited in the run trace.

## Boundaries
- Depends on: `db/` (context_docs, agent_context, skill_context tables), `platform/errors.ts`
- Consumed by: `client/` (context page, agent editor context tab, skill editor context tab, run trace panel)
- Do NOT: bypass the path traversal guard in `service.ts` — always call `validatePath` before disk I/O.

## Entry points
- `routes.ts` — all `/context/*`, `/agents/:id/context/*`, `/skills/:id/context/*` routes
- `repository.ts` — `ProjectContextRepository` (context_docs scan/list/add/usage/status)
- `service.ts` — `ProjectContextService` (file read/write, atomic write, truncation)
- `agent-context.repo.ts` — `AgentContextRepository` (attach/detach/reorder for agent_context)
- `skill-context.repo.ts` — `SkillContextRepository` (attach/detach/reorder for skill_context)
- `collect-context-docs.ts` — `collectContextDocs` helper (run-executor integration)

## Conventions
- **Path traversal guard**: every read/write resolves `path.resolve(cloneRoot, relativePath)` and asserts it starts with `cloneRoot + path.sep` before proceeding.
- **Atomic write**: `writeFile` writes to `${path}.tmp` then `fs.rename` — never direct overwrite.
- **Max 20 docs**: both DB CHECK constraint and API-layer check in `attach()` enforce REQ-18.
- **Deduplication**: `collectContextDocs` deduplicates by path; direct agent attachments win over skill-inherited ones.
- **2 MB total cap**: the run executor drops lowest-order-last docs when total exceeds 2 MB.
