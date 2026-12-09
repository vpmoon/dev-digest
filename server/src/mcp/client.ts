// Standalone MCP process — no DI container available.
// All I/O goes through the REST API at DEVDIGEST_API_URL.

import { z } from 'zod';

const BASE_URL = process.env['DEVDIGEST_API_URL'] ?? 'http://127.0.0.1:3001';
const DEBUG = process.env['DEBUG'] === '1';

function debugLog(...args: unknown[]): void {
  if (DEBUG) {
    console.error('[mcp-client]', ...args);
  }
}

/** Typed error thrown when the API returns non-2xx or Zod parse fails. */
export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'ApiClientError';
    Error.captureStackTrace(this, this.constructor);
  }
}

async function handleResponse<T>(
  response: Response,
  responseSchema: z.ZodType<T>,
  url: string,
): Promise<T> {
  if (!response.ok) {
    debugLog(`Non-2xx response from ${url}: ${response.status}`);
    throw new ApiClientError(
      `API request failed: ${response.status} ${response.statusText}`,
      response.status,
    );
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch (err) {
    throw new ApiClientError(`Failed to parse JSON response from ${url}: ${String(err)}`);
  }

  const result = responseSchema.safeParse(json);
  if (!result.success) {
    debugLog(`Zod parse failure for ${url}:`, result.error.format());
    throw new ApiClientError(
      `Response validation failed for ${url}: ${result.error.message}`,
    );
  }

  return result.data;
}

export async function apiGet<T>(path: string, responseSchema: z.ZodType<T>): Promise<T> {
  const url = `${BASE_URL}${path}`;
  debugLog(`GET ${url}`);

  let response: Response;
  try {
    response = await fetch(url);
  } catch (err) {
    throw new ApiClientError(`Network error on GET ${url}: ${String(err)}`);
  }

  return handleResponse(response, responseSchema, url);
}

export async function apiPost<T>(
  path: string,
  body: unknown,
  responseSchema: z.ZodType<T>,
): Promise<T> {
  const url = `${BASE_URL}${path}`;
  debugLog(`POST ${url}`);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new ApiClientError(
        'Review timed out after 120s — the run may still be completing in the background. Use get_findings to check results.',
      );
    }
    throw new ApiClientError(`Network error on POST ${url}: ${String(err)}`);
  }

  return handleResponse(response, responseSchema, url);
}
