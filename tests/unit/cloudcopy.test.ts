import { afterEach, describe, expect, it, vi } from 'vitest';
import { manifestJson, parseManifest } from '../../src/codec/codec';
import { newerInCloud } from '../../src/cloud/latest';
import type { Manifest } from '../../src/store/state';

const SHA = 'a'.repeat(64);
const URL_OK = 'https://cloud.portable.parts/p/' + 'A'.repeat(22);
const base = (cloud?: unknown): Manifest =>
  ({ v: 1, title: 'Part', units: { display: 'mm', decimals: 3 }, files: [], views: [], replies: [], cloud }) as Manifest;

describe('a copy downloaded from the Cloud', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps its Cloud link and version, and drops anything pointing elsewhere', () => {
    expect(parseManifest(manifestJson(base({ url: URL_OK, sha: SHA }))).cloud).toEqual({ url: URL_OK, sha: SHA });
    for (const bad of [
      { url: 'https://evil.example/p/' + 'A'.repeat(22), sha: SHA },
      { url: 'http://cloud.portable.parts/p/' + 'A'.repeat(22), sha: SHA },
      { url: URL_OK + '/../x', sha: SHA },
      { url: URL_OK, sha: 'nope' },
    ]) expect(parseManifest(JSON.stringify({ ...JSON.parse(manifestJson(base())), cloud: bad })).cloud).toBeUndefined();
    expect(manifestJson(base())).not.toContain('"cloud"');
  });

  it('asks only for the fingerprint, without cookies, and says when the Cloud is newer', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ sha: 'b'.repeat(64) })));
    expect(await newerInCloud(base({ url: URL_OK, sha: SHA }))).toBe(URL_OK);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(URL_OK.replace('/p/', '/api/parts/') + '/latest');
    expect(init).toMatchObject({ credentials: 'omit' });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ sha: SHA })));
    expect(await newerInCloud(base({ url: URL_OK, sha: SHA }))).toBeNull();
    fetchMock.mockResolvedValue(new Response('{}', { status: 404 }));
    expect(await newerInCloud(base({ url: URL_OK, sha: SHA }))).toBeNull();
    fetchMock.mockRejectedValue(new Error('offline'));
    expect(await newerInCloud(base({ url: URL_OK, sha: SHA }))).toBeNull();
    expect(await newerInCloud(base())).toBeNull();
  });
});
