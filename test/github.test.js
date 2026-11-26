import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GitHubClient, GitHubError, RateLimitError } from '../src/github.js';

function json(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

function scriptedFetch(responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: new URL(url), headers: init.headers });
    return responses.shift();
  };
  return { fetch, calls };
}

test('searchRepos sends the query, paging and auth header', async () => {
  const { fetch, calls } = scriptedFetch([
    json({ total_count: 0, items: [] }, { headers: { 'x-ratelimit-limit': '30', 'x-ratelimit-remaining': '29' } }),
  ]);
  const client = new GitHubClient({ token: 'secret', userAgent: 'test-agent', fetch });

  const result = await client.searchRepos('language:go is:public', { sort: 'stars', perPage: 100, page: 3 });

  assert.deepEqual(result, { total_count: 0, items: [] });
  const [{ url, headers }] = calls;
  assert.equal(url.origin + url.pathname, 'https://api.github.com/search/repositories');
  assert.equal(url.searchParams.get('q'), 'language:go is:public');
  assert.equal(url.searchParams.get('sort'), 'stars');
  assert.equal(url.searchParams.get('order'), 'desc');
  assert.equal(url.searchParams.get('per_page'), '100');
  assert.equal(url.searchParams.get('page'), '3');
  assert.equal(headers.Authorization, 'Bearer secret');
  assert.equal(headers['User-Agent'], 'test-agent');
  assert.equal(client.rateLimit.remaining, 29);
});

test('best-match sort and a missing token add nothing to the request', async () => {
  const { fetch, calls } = scriptedFetch([json({ total_count: 0, items: [] })]);
  await new GitHubClient({ fetch }).searchIssues('is:issue', { sort: 'best-match' });

  const [{ url, headers }] = calls;
  assert.equal(url.pathname, '/search/issues');
  assert.equal(url.searchParams.has('sort'), false);
  assert.equal(url.searchParams.has('order'), false);
  assert.equal('Authorization' in headers, false);
  assert.equal('User-Agent' in headers, false);
});

test('a rate-limited response throws RateLimitError with the wait time', async () => {
  const { fetch } = scriptedFetch([
    json(
      { message: 'API rate limit exceeded' },
      { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1030' } },
    ),
  ]);
  const client = new GitHubClient({ fetch, now: () => 1_000_000 });

  await assert.rejects(client.searchRepos('x'), (error) => {
    assert.ok(error instanceof RateLimitError);
    assert.equal(error.status, 403);
    assert.equal(error.retryAfterMs, 31_000);
    return true;
  });
});

test('waitOnRateLimit sleeps for the retry-after time and retries', async () => {
  const { fetch, calls } = scriptedFetch([
    json({ message: 'You have exceeded a secondary rate limit' }, { status: 429, headers: { 'retry-after': '7' } }),
    json({ total_count: 1, items: [{ id: 1 }] }),
  ]);
  const sleeps = [];
  const waits = [];
  const client = new GitHubClient({
    fetch,
    waitOnRateLimit: true,
    sleep: async (ms) => sleeps.push(ms),
    onWait: (ms) => waits.push(ms),
  });

  const result = await client.searchRepos('x');

  assert.equal(result.total_count, 1);
  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [7000]);
  assert.deepEqual(waits, [7000]);
});

test('a secondary rate limit backs off for a minute, then longer, ignoring the primary reset time', async () => {
  const secondary = () =>
    json(
      { message: 'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.' },
      { status: 403, headers: { 'x-ratelimit-remaining': '17', 'x-ratelimit-reset': '1002' } },
    );
  const { fetch, calls } = scriptedFetch([secondary(), secondary(), json({ total_count: 0, items: [] })]);
  const sleeps = [];
  const client = new GitHubClient({ fetch, waitOnRateLimit: true, now: () => 1_000_000, sleep: async (ms) => sleeps.push(ms) });

  await client.searchRepos('x');

  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [60_000, 120_000]);
});

test('minIntervalMs spaces requests out', async () => {
  const ok = () => json({ total_count: 0, items: [] });
  const { fetch } = scriptedFetch([ok(), ok(), ok()]);
  let clock = 5_000;
  const sleeps = [];
  const client = new GitHubClient({
    fetch,
    minIntervalMs: 2000,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });

  await client.searchRepos('a');
  clock += 500;
  await client.searchRepos('b');
  clock += 3000;
  await client.searchRepos('c');

  assert.deepEqual(sleeps, [1500]);
});

test('waitOnRateLimit gives up when the wait is longer than maxWaitMs', async () => {
  const { fetch } = scriptedFetch([json({ message: 'slow down' }, { status: 429, headers: { 'retry-after': '3600' } })]);
  const client = new GitHubClient({ fetch, waitOnRateLimit: true, maxWaitMs: 60_000, sleep: async () => {} });

  await assert.rejects(client.searchRepos('x'), RateLimitError);
});

test('other failures throw GitHubError with the API message', async () => {
  const { fetch } = scriptedFetch([
    json({ message: 'Validation Failed', errors: [{ message: 'The search is longer than 256 characters.' }] }, { status: 422 }),
  ]);

  await assert.rejects(new GitHubClient({ fetch }).searchRepos('x'), (error) => {
    assert.ok(error instanceof GitHubError);
    assert.ok(!(error instanceof RateLimitError));
    assert.equal(error.status, 422);
    assert.match(error.message, /422: Validation Failed \(The search is longer than 256 characters\.\)/);
    return true;
  });
});

test('a plain 403 is not treated as a rate limit', async () => {
  const { fetch } = scriptedFetch([json({ message: 'Resource not accessible' }, { status: 403 })]);
  await assert.rejects(new GitHubClient({ fetch }).searchRepos('x'), (error) => !(error instanceof RateLimitError));
});
