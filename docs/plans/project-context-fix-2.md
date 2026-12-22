# Fix round 2 — project-context

## Findings to fix

- C-NEW `server/src/modules/project-context/routes.ts:27-48` · onion-architecture · `resolveCloneRoot` runs `container.db.select(...)` against `t.repos` directly inside the route plugin — move to `ProjectContextRepository`

## Backend fix steps

### BF1 — Move resolveCloneRoot into ProjectContextRepository
- File(s): `server/src/modules/project-context/routes.ts`, `server/src/modules/project-context/repository.ts`
- Fix: Add `resolveCloneRoot(workspaceId: string, repoId?: string): Promise<string>` method to `ProjectContextRepository` containing the two Drizzle queries currently at `routes.ts:27-48`; replace the `resolveCloneRoot` helper function in `routes.ts` with calls to `contextRepo.resolveCloneRoot(workspaceId, repoId)` in each handler that uses it; delete the now-unused helper from `routes.ts`
- Skill: onion-architecture
