# Local MCP Server for DevDigest

## Goal

Expose five MCP tools — `list_agents`, `run_agent_on_pr`, `get_findings`, `get_conventions`, `get_blast_radius` — as a stdio MCP server so AI assistants (Claude Desktop, Claude Code) can drive PR reviews through natural language. The server lives inside `server/src/mcp/` and calls the existing REST API at `localhost:3001`, adding zero new Fastify routes.

## Non-goals

- No new Fastify routes or Drizzle changes.
- No auth integration — the MCP server inherits the same local-only trust model as the API.
- `get_conventions` and `get_blast_radius` are stubs; full implementation is a future milestone.
- No streaming/SSE bridge from run events to MCP (the `run_agent_on_pr` tool is synchronous — it posts and returns the finished runs).
- No publishing the MCP server as a separate npm package.
- No changes to `client/`.

## Requirements

- REQ-1: Running `pnpm -C server mcp` starts a stdio JSON-RPC server that Claude Desktop and Claude Code can connect to via `.claude/settings.local.json`.
- REQ-2: `list_agents` calls `GET /agents` and returns an array of `{ id, name, description, provider, model, enabled }` objects.
- REQ-3: `run_agent_on_pr` calls `POST /pulls/:pullId/review` with `{ agentId }` and returns `{ pr_id, runs, reviews }`.
- REQ-4: `get_findings` calls `GET /pulls/:pullId/reviews` and returns the array of `ReviewRecord` objects.
- REQ-5: `get_conventions` returns `{ stub: true, message: "Conventions milestone not yet implemented" }` without calling the API.
- REQ-6: `get_blast_radius` returns `{ stub: true, message: "Blast-radius milestone not yet implemented" }` without calling the API.
- REQ-7: Every tool error (network failure, non-2xx API response, Zod parse failure) returns `{ isError: true, content: [{ type: "text", text: "<message>" }] }` and never throws.
- REQ-8: No JSON-RPC-illegal output reaches stdout; all logging uses `console.error`.
- REQ-9: `@modelcontextprotocol/sdk` is added to `server/package.json` dependencies and the `"mcp"` script is added to `scripts`.
- REQ-10: `.claude/settings.local.json` gains an `mcpServers` entry pointing to the new entry point.

## Tool descriptions (exact strings for `server.tool()`)

Keep each description under 200 tokens. Write for the model ("call when you need X"), not for a human reader.

| Tool | Description string |
|---|---|
| `list_agents` | `"List all configured reviewer agents. Call when you need agent IDs or names before running a review."` |
| `run_agent_on_pr` | `"Start an AI review of a pull request. Requires pullId (PR UUID) and agentId (agent UUID). Returns run results when complete."` |
| `get_findings` | `"Get all review findings for a pull request. Call after run_agent_on_pr to read the results. Requires pullId."` |
| `get_conventions` | `"Read repository coding conventions. Stub — not yet implemented. Returns { stub: true }."` |
| `get_blast_radius` | `"Estimate the blast radius of a pull request. Stub — not yet implemented. Returns { stub: true }."` |

## Contracts

No shared Zod contracts (`server/src/vendor/shared/`) change. The MCP server imports existing types as read-only consumers. The tool input schemas are defined exclusively inside `server/src/mcp/` and are not re-exported.

Exact input schemas for all tools:

```ts
// server/src/mcp/tools/list-agents.ts
export const ListAgentsInput = z.object({});
// no parameters
```

```ts
// server/src/mcp/tools/run-agent-on-pr.ts
export const RunAgentOnPrInput = z.object({
  pullId: z.string().min(1).describe("UUID of the pull request to review"),
  agentId: z.string().min(1).describe("UUID of the agent to run"),
});
```

```ts
// server/src/mcp/tools/get-findings.ts
export const GetFindingsInput = z.object({
  pullId: z.string().min(1).describe("UUID of the pull request"),
});
```

```ts
// server/src/mcp/tools/get-conventions.ts
export const GetConventionsInput = z.object({
  repoId: z.string().min(1).describe("UUID of the repository"),
});
```

```ts
// server/src/mcp/tools/get-blast-radius.ts
export const GetBlastRadiusInput = z.object({
  pullId: z.string().min(1).describe("UUID of the pull request"),
});
```

```ts
// server/src/mcp/client.ts
// All fetch calls go through this module. No other file in server/src/mcp/ calls fetch directly.
// The base URL is read from process.env.DEVDIGEST_API_URL ?? 'http://127.0.0.1:3001'
export async function apiGet<T>(path: string, responseSchema: z.ZodType<T>): Promise<T>
export async function apiPost<T>(path: string, body: unknown, responseSchema: z.ZodType<T>): Promise<T>
// Both throw ApiClientError (a typed subclass of Error) on non-2xx or Zod parse failure.
// Callers catch and convert to { isError: true, content: [...] }.
```

## Backend steps

### B1 — Add `@modelcontextprotocol/sdk` dependency and `mcp` script

- **Requirement:** REQ-1, REQ-9
- **Depends on:** None
- **File(s):** `server/package.json`
- **Change:** Add `"@modelcontextprotocol/sdk": "^1.0.0"` (or current stable) to `dependencies`. Add `"mcp": "tsx src/mcp/index.ts"` to `scripts`. Run `pnpm install` inside `server/` after editing.
- **Tests:** `server/src/mcp/index.test.ts` — import `McpServer` from `@modelcontextprotocol/sdk/server/mcp.js` and assert it is a constructor (smoke import test; no network call).
- **Acceptance:** `pnpm -C server typecheck` is clean AND the smoke import test passes.
- **Red-flag check:** `@modelcontextprotocol/sdk` appears in `devDependencies` instead of `dependencies` — the production `start` script would fail without it at runtime.

### B2 — Implement `server/src/mcp/client.ts`

- **Requirement:** REQ-7, REQ-8
- **Depends on:** B1
- **File(s):** `server/src/mcp/client.ts`
- **Change:** Thin fetch wrapper. Reads `DEVDIGEST_API_URL` (default `http://127.0.0.1:3001`). Exports `apiGet` and `apiPost`. Throws `ApiClientError` on non-2xx HTTP status codes or Zod parse failures. Never writes to stdout; uses `console.error` for debug logging behind a `DEBUG` env flag.
  - `apiPost` must pass `signal: AbortSignal.timeout(120_000)` on every call — `POST /pulls/:id/review` blocks until the LLM review completes (can take 30–90 s). On timeout, throw `ApiClientError` with message: `"Review timed out after 120s — the run may still be completing in the background. Use get_findings to check results."`.
  - Add this comment at the top of the file: `// Standalone MCP process — no DI container available. // All I/O goes through the REST API at DEVDIGEST_API_URL.`
- **Tests:** `server/src/mcp/client.test.ts` — use `vi.stubGlobal('fetch', ...)` to simulate: (a) successful 200 with valid JSON, (b) 404 response, (c) 200 with invalid JSON shape, (d) `AbortError` (timeout). Assert `ApiClientError` is thrown for cases (b), (c), and (d) with actionable messages.
- **Acceptance:** All four test cases pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** `apiGet`/`apiPost` swallow errors and return `undefined` or `null` instead of throwing.

### B3 — Implement `list-agents.ts` tool

- **Requirement:** REQ-2
- **Depends on:** B2
- **File(s):** `server/src/mcp/tools/list-agents.ts`
- **Tool registration:**
  - `name`: `"list_agents"`
  - `description`: `"List all configured reviewer agents with their IDs, names, and enabled status. Call this first to discover available agents before running a review."`
  - `annotations`: `{ title: "List Agents", readOnlyHint: true, idempotentHint: true, openWorldHint: false }`
  - `outputSchema`: `z.object({ agents: z.array(z.object({ id: z.string(), name: z.string(), description: z.string(), provider: z.string(), model: z.string(), enabled: z.boolean() })) })`
- **Change:** Export `registerListAgents(server: McpServer)`. Handler calls `apiGet('/agents', z.array(Agent))` (using `Agent` from `@devdigest/shared`). Returns both `content` (text fallback) and `structuredContent`. Catch `ApiClientError` and return `{ isError: true, content: [{ type: "text", text: "Cannot reach DevDigest API at <url> — is the server running? (pnpm -C server dev)" }] }`.
- **Tests:** `server/src/mcp/tools/list-agents.test.ts` — mock `../client.ts` with `vi.mock`. Assert: (a) successful call returns `structuredContent.agents` array; (b) `ApiClientError` returns `{ isError: true }` with actionable message.
- **Acceptance:** Both test cases pass AND `pnpm -C server typecheck` is clean.
- **Red-flag check:** Handler returns raw API row with internal fields that `Agent` Zod schema should strip.

### B4 — Implement `run-agent-on-pr.ts` tool

- **Requirement:** REQ-3
- **Depends on:** B2
- **File(s):** `server/src/mcp/tools/run-agent-on-pr.ts`
- **Tool registration:**
  - `name`: `"run_agent_on_pr"`
  - `description`: `"Start an AI review of a pull request. Requires pullId (PR UUID) and agentId (agent UUID). Use list_agents first to get a valid agentId. Returns run results when complete."`
  - `annotations`: `{ title: "Run Agent on PR", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }`
  - `outputSchema`: `z.object({ runId: z.string(), status: z.string(), findingsCount: z.number().int(), verdict: z.enum(["request_changes","approve","comment"]).nullable() })`
- **Change:** Export `registerRunAgentOnPr(server: McpServer)`. Handler calls `apiPost('/pulls/${input.pullId}/review', { agentId: input.agentId }, RunReviewResponse)` where `RunReviewResponse` = `z.object({ pr_id: z.string(), runs: z.array(z.any()), reviews: z.array(z.any()) })`. Returns both `content` and `structuredContent`. On `ApiClientError`, return `{ isError: true, content: [...] }` with the error message (includes timeout hint if applicable).
- **Tests:** `server/src/mcp/tools/run-agent-on-pr.test.ts` — mock `../client.ts`. Assert: (a) success returns `structuredContent` with `pr_id` and `runs`; (b) `ApiClientError` returns `{ isError: true }`; (c) timeout error message mentions `get_findings`.
- **Acceptance:** All three test cases pass AND typecheck is clean.
- **Red-flag check:** Handler passes `agentId` as a query param instead of in the POST body.

### B5 — Implement `get-findings.ts` tool

- **Requirement:** REQ-4
- **Depends on:** B2
- **File(s):** `server/src/mcp/tools/get-findings.ts`
- **Tool registration:**
  - `name`: `"get_findings"`
  - `description`: `"Get all review findings for a pull request. Each finding includes severity, location, and suggestion. Call after run_agent_on_pr completes."`
  - `annotations`: `{ title: "Get Findings", readOnlyHint: true, idempotentHint: true, openWorldHint: false }`
  - `outputSchema`: `z.object({ findings: z.array(z.object({ id: z.string(), severity: z.enum(["CRITICAL","WARNING","SUGGESTION"]), kind: z.string(), title: z.string(), body: z.string(), filePath: z.string().nullable(), line: z.number().nullable(), verdict: z.enum(["request_changes","approve","comment"]).nullable() })) })`
- **Change:** Export `registerGetFindings(server: McpServer)`. Handler calls `apiGet('/pulls/${input.pullId}/reviews', z.array(ReviewRecord))`. Returns `structuredContent` and `content`. On empty array, return `{ isError: true, content: [{ type: "text", text: "No reviews found for pull request '<id>'. Run run_agent_on_pr first." }] }`.
- **Tests:** `server/src/mcp/tools/get-findings.test.ts` — mock `../client.ts`. Assert: (a) returns `structuredContent.findings`; (b) empty array returns `{ isError: true }` with hint; (c) `ApiClientError` returns `{ isError: true }`.
- **Acceptance:** All three test cases pass AND typecheck is clean.
- **Red-flag check:** Response schema uses `z.array(Finding)` instead of `z.array(ReviewRecord)`.

### B6 — Implement stub tools `get-conventions.ts` and `get-blast-radius.ts`

- **Requirement:** REQ-5, REQ-6
- **Depends on:** B1
- **File(s):** `server/src/mcp/tools/get-conventions.ts`, `server/src/mcp/tools/get-blast-radius.ts`
- **Tool registrations:**
  - `get_conventions`: description `"Read repository coding conventions. Not yet implemented — returns a stub."`, `annotations: { readOnlyHint: true, idempotentHint: true }`
  - `get_blast_radius`: description `"Estimate which parts of the codebase a pull request could affect. Not yet implemented — returns a stub."`, `annotations: { readOnlyHint: true, idempotentHint: true }`
  - Both: `outputSchema: z.object({ stub: z.literal(true), message: z.string() })`
- **Change:** Each exports a `register*` function. Neither calls `apiGet`/`apiPost`. Both return `structuredContent: { stub: true, message: "..." }` and matching `content` text fallback.
- **Tests:** Assert each returns `structuredContent.stub === true` and `isError` is not set.
- **Acceptance:** All four assertions pass AND typecheck is clean.
- **Red-flag check:** Stubs import `../client.ts` and issue a real fetch.

### B7 — Implement `server/src/mcp/index.ts` entry point

- **Requirement:** REQ-1, REQ-8
- **Depends on:** B3, B4, B5, B6
- **File(s):** `server/src/mcp/index.ts`
- **Change:** Create `McpServer` with name `devdigest` and version from `process.env.npm_package_version ?? '0.0.0'`. Call each `register*` function. Attach `StdioServerTransport` and `await server.connect(transport)`. Add `process.on('uncaughtException', ...)` guard. No top-level `console.log`.
- **Tests:** Extend smoke test — assert all five tool names appear. Mock `StdioServerTransport` to avoid binding to actual stdio.
- **Acceptance:** All tool-name assertions pass AND typecheck is clean.
- **Red-flag check:** `server.connect(transport)` is not awaited.

### B8 — Add MCP server config to `.mcp.json`

- **Requirement:** REQ-10
- **Depends on:** B7
- **File(s):** `.mcp.json` (project root)
- **Note:** `mcpServers` is not a valid field in `.claude/settings.local.json` — Claude Code reads MCP server config from `.mcp.json` at the project root (or `~/.claude/mcp.json` for user-level config).
- **Change:** Create `.mcp.json` at project root:
  ```json
  {
    "mcpServers": {
      "devdigest": {
        "command": "pnpm",
        "args": ["-C", "server", "mcp"],
        "env": {}
      }
    }
  }
  ```
- **Acceptance:** `.mcp.json` is valid JSON AND Claude Code lists `devdigest` in `/mcp`.
- **Red-flag check:** File written to `.claude/settings.local.json` instead — schema validator will reject it.

## UI steps

None. This feature is entirely within `server/src/mcp/`.

## Open questions

1. The current stable version of `@modelcontextprotocol/sdk` must be verified against Node 22 + ESM (`"type": "module"` in `server/package.json`). If the SDK ships only CJS, a `createRequire` wrapper is needed. Resolve before B1.
2. `McpServer` introspection API (listing registered tools) must be verified against the SDK version chosen in B1. If not available, B7's test strategy must use a mock transport that records `tools/list` JSON-RPC calls instead.
