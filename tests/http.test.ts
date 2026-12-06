import { describe, expect, it } from 'vitest';
import { readJsonResponse } from '../src/lib/http';

describe('readJsonResponse', () => {
  it('parses valid JSON responses', async () => {
    const res = new Response(JSON.stringify({ ok: true, count: 4 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    await expect(readJsonResponse<{ ok: boolean; count: number }>(res)).resolves.toEqual({
      ok: true,
      count: 4,
    });
  });

  it('throws server JSON error message when status is not ok', async () => {
    const res = new Response(JSON.stringify({ error: 'ERC-8004 reverted' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
    await expect(readJsonResponse(res)).rejects.toThrow('ERC-8004 reverted');
  });

  it('converts non-JSON Vercel 504 plain text/HTML errors into readable HTTP errors', async () => {
    const res = new Response('An error occurred while executing the serverless function.', {
      status: 504,
      statusText: 'Gateway Timeout',
    });
    await expect(readJsonResponse(res)).rejects.toThrow(
      'HTTP 504 Gateway Timeout: An error occurred while executing the serverless function.',
    );
  });
});
