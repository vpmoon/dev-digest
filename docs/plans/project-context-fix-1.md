# Fix round 1 — project-context

## Findings to fix

- C-1 `server/src/vendor/shared/contracts/project-context.ts:8` · response-schema · Remove `workspaceId` from `ContextDoc` Zod schema; update `toContextDocDto` mapper in `repository.ts` to omit it
- C-2 `server/src/modules/project-context/routes.ts:164-178,196-205` · onion-architecture · Move inline `db.select` calls out of route handlers into new repo methods `updateSizeByPath` and `getUsageByPath`
- C-3 `server/src/modules/project-context/routes.ts:75-78` · onion-architecture · Replace `new ProjectContextRepository(...)`, `new ProjectContextService()`, `new AgentContextRepository(...)`, `new SkillContextRepository(...)` with reads from `app.container.*`; add `ProjectContextRepository` lazy getter to `container.ts`
- M-1 `client/src/lib/hooks/project-context.ts:19` · breaking-change · Remove `workspaceId` from local `ContextDoc` interface mirror
- M-2 `client/src/lib/hooks/project-context.ts:17-74` · onion-architecture · Replace all local type mirror declarations with imports from `@devdigest/shared` (via `client/src/vendor/shared`)
- M-4 `server/src/modules/project-context/agent-context.repo.ts:112` · drizzle-orm-patterns · Add check: if `validIds.length < ownedIds.size` throw `AppError('reorder_incomplete', 'doc_ids must include all currently-attached documents', 422)`; apply same fix to `skill-context.repo.ts`

## Backend fix steps

### BF1 — Remove workspaceId from ContextDoc contract and mapper
- File(s): `server/src/vendor/shared/contracts/project-context.ts`, `server/src/modules/project-context/repository.ts`
- Fix: Remove `workspaceId: z.string().uuid()` from `ContextDoc` schema (line 8); remove `workspaceId` from `toContextDocDto` mapper return object
- Skill: response-schema

### BF2 — Move inline db.select out of routes into repo methods
- File(s): `server/src/modules/project-context/routes.ts`, `server/src/modules/project-context/repository.ts`
- Fix: Add `updateSizeByPath(workspaceId, path, size)` and `getUsageByPath(workspaceId, path)` methods to `ProjectContextRepository`; replace the inline `db.select` + `db.update` blocks in `routes.ts:164-178` and `routes.ts:196-205` with calls to these new methods
- Skill: onion-architecture

### BF3 — Use container instead of new in route plugin
- File(s): `server/src/modules/project-context/routes.ts`, `server/src/platform/container.ts`
- Fix: Add `projectContextRepo` lazy getter to `container.ts` following the `agentsRepo` pattern; replace the four `new …(app.container.db)` calls at `routes.ts:75-78` with `app.container.projectContextRepo`, `app.container.agentContextRepo`, `app.container.skillContextRepo`, `app.container.contextService`
- Skill: onion-architecture

### BF4 — Validate complete ID list in reorder
- File(s): `server/src/modules/project-context/agent-context.repo.ts`, `server/src/modules/project-context/skill-context.repo.ts`
- Fix: After computing `validIds`, check `validIds.length < ownedIds.size` and throw `new AppError('reorder_incomplete', 'doc_ids must include all currently-attached documents', 422)` if true; apply identical check in `SkillContextRepository.reorder`
- Skill: drizzle-orm-patterns

## UI fix steps

### UF1 — Remove workspaceId from client type mirror
- File(s): `client/src/lib/hooks/project-context.ts`
- Fix: Remove `workspaceId: string` field from the local `ContextDoc` interface at line 19
- Skill: breaking-change

### UF2 — Replace local type mirrors with @devdigest/shared imports
- File(s): `client/src/lib/hooks/project-context.ts`
- Fix: Delete the local type declarations at lines 17-74 and replace with `import type { ContextDoc, AgentContextLink, SkillContextLink, ContextDocUsage, ContextIndexStatus, ContextFileContent } from '@devdigest/shared'`; remove the "BLOCKED on B2" comment
- Skill: onion-architecture
