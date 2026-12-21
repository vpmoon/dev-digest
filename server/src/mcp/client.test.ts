import { describe, it, expect, vi, afterEach } from 'vitest';
import { z } from 'zod';
import { apiGet, apiPost, ApiClientError } from './client.js';

const ResponseSchema = z.object({ id: z.string(), name: z.string() });

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeFetchStub(status: number, body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Not Found',
    json: async () => body,
  });
}

describe('apiGet', () => {
  it('(a) returns parsed data on 200 with valid JSON', async () => {
    vi.stubGlobal('fetch', makeFetchStub(200, { id: '1', name: 'Alice' }));
    const result = await apiGet('/test', ResponseSchema);
    expect(result).toEqual({ id: '1', name: 'Alice' });
  });

  it('(b) throws ApiClientError on 404 response', async () => {
    vi.stubGlobal('fetch', makeFetchStub(404, { error: 'not found' }));
    await expect(apiGet('/test', ResponseSchema)).rejects.toBeInstanceOf(ApiClientError);
    await expect(apiGet('/test', ResponseSchema)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('(c) throws ApiClientError on 200 with invalid JSON shape', async () => {
    vi.stubGlobal('fetch', makeFetchStub(200, { wrong: 'shape' }));
    await expect(apiGet('/test', ResponseSchema)).rejects.toBeInstanceOf(ApiClientError);
  });
});

describe('apiPost', () => {
  it('(a) returns parsed data on 200 with valid JSON', async () => {
    vi.stubGlobal('fetch', makeFetchStub(200, { id: '2', name: 'Bob' }));
    const result = await apiPost('/test', { payload: true }, ResponseSchema);
    expect(result).toEqual({ id: '2', name: 'Bob' });
  });

  it('(b) throws ApiClientError on 404 response', async () => {
    vi.stubGlobal('fetch', makeFetchStub(404, {}));
    await expect(apiPost('/test', {}, ResponseSchema)).rejects.toBeInstanceOf(ApiClientError);
  });

  it('(c) throws ApiClientError on 200 with invalid JSON shape', async () => {
    vi.stubGlobal('fetch', makeFetchStub(200, { bad: 'data' }));
    await expect(apiPost('/test', {}, ResponseSchema)).rejects.toBeInstanceOf(ApiClientError);
  });

  it('(d) throws ApiClientError with timeout hint on AbortError (TimeoutError)', async () => {
    const timeoutError = Object.assign(new Error('The operation was aborted'), {
      name: 'TimeoutError',
    });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(timeoutError));
    await expect(apiPost('/test', {}, ResponseSchema)).rejects.toBeInstanceOf(ApiClientError);
    await expect(apiPost('/test', {}, ResponseSchema)).rejects.toMatchObject({
      message: expect.stringContaining('get_findings'),
    });
  });

  it('sends body as JSON with correct Content-Type header', async () => {
    const fetchMock = makeFetchStub(200, { id: '3', name: 'Carol' });
    vi.stubGlobal('fetch', fetchMock);
    await apiPost('/test', { agentId: 'abc' }, ResponseSchema);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/test'),
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: 'abc' }),
      }),
    );
  });
});
