import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../auth/auth.service';
import { NhostService } from './nhost.service';
import { WorkerApiService } from './worker-api.service';

describe('WorkerApiService', () => {
  const fetchMock = vi.fn();
  let token: string | null;
  let restore: () => void;
  const answer = (body: string, status = 200) => fetchMock.mockResolvedValueOnce(new Response(body, { status }));
  const api = () => TestBed.inject(WorkerApiService);

  beforeEach(() => {
    token = null;
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    const ready = new Promise<void>((resolve) => (restore = resolve));
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { ready } },
        { provide: NhostService, useValue: { auth: { getAccessToken: () => token } } },
      ],
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('waits for the stored session, then sends its token', async () => {
    answer('{"a":1}');
    const result = api().call('GET', '/api/x');
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    token = 't';
    restore();
    expect(await result).toEqual({ ok: true, value: { a: 1 } });
    expect(fetchMock).toHaveBeenCalledWith('/api/x', { method: 'GET', headers: { Authorization: 'Bearer t' } });
  });

  it('sends a body as JSON, even an empty one', async () => {
    token = 't';
    restore();
    answer('false');
    expect(await api().call('POST', '/api/x', {})).toEqual({ ok: true, value: false });
    expect(fetchMock.mock.calls[0][1]).toEqual({
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
      body: '{}',
    });
  });

  it('says what went wrong instead of throwing', async () => {
    restore();
    expect(await api().call('GET', '/api/x')).toMatchObject({ ok: false, status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
    token = 't';
    answer('{"error":"No","problems":["Why"]}', 409);
    expect(await api().call('GET', '/api/x')).toMatchObject({ ok: false, status: 409, error: 'No', problems: ['Why'] });
    // Without the Worker, the site's own page answers.
    answer('<html>', 200);
    expect(await api().call('GET', '/api/x')).toMatchObject({ ok: false, error: 'Request failed (200)' });
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await api().call('GET', '/api/x')).toMatchObject({ ok: false, status: 0 });
  });
});
