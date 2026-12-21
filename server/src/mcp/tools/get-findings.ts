import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ReviewRecord } from '@devdigest/shared';
import { apiGet, ApiClientError } from '../client.js';

export const GetFindingsInput = z.object({
  pullId: z.string().min(1).describe('UUID of the pull request'),
});

const FindingOutputSchema = z.object({
  id: z.string(),
  severity: z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']),
  kind: z.string(),
  title: z.string(),
  body: z.string(),
  filePath: z.string().nullable(),
  line: z.number().nullable(),
  verdict: z.enum(['request_changes', 'approve', 'comment']).nullable(),
});

const GetFindingsOutputSchema = z.object({
  findings: z.array(FindingOutputSchema),
});

export function registerGetFindings(server: McpServer): void {
  server.registerTool(
    'get_findings',
    {
      title: 'Get Findings',
      description:
        'Get all review findings for a pull request. Each finding includes severity, location, and suggestion. Call after run_agent_on_pr completes.',
      inputSchema: GetFindingsInput.shape,
      outputSchema: GetFindingsOutputSchema.shape,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (input) => {
      try {
        const reviews = await apiGet(`/pulls/${input.pullId}/reviews`, z.array(ReviewRecord));

        if (reviews.length === 0) {
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: `No reviews found for pull request '${input.pullId}'. Run run_agent_on_pr first.`,
              },
            ],
          };
        }

        // Flatten all findings across all reviews into the MCP output shape
        const findings = reviews.flatMap((review) =>
          review.findings.map((f) => ({
            id: f.id,
            severity: f.severity,
            kind: f.kind ?? 'finding',
            title: f.title,
            body: f.rationale,
            filePath: f.file ?? null,
            line: f.start_line ?? null,
            verdict: review.verdict ?? null,
          })),
        );

        return {
          content: [{ type: 'text' as const, text: JSON.stringify(findings) }],
          structuredContent: { findings },
        };
      } catch (err) {
        const message = err instanceof ApiClientError ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text' as const, text: message }],
        };
      }
    },
  );
}
