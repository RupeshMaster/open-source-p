import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collectRepos, splitSlice } from '../src/collect.js';
import { fakeRepoClient, repoItem } from './helpers.js';

const NOW = new Date('2026-11-26T00:00:00Z');

function day(offset) {
  return new Date(Date.UTC(2015, 0, 1 + offset)).toISOString();
}

test('splitSlice halves a star range at the geometric midpoint', () => {
  assert.deepEqual(splitSlice({ minStars: 0, maxStars: null, created: null }, 400_000, NOW), [
    { minStars: 0, maxStars: 632, created: null },
    { minStars: 633, maxStars: 400_000, created: null },
  ]);
  assert.deepEqual(splitSlice({ minStars: 5, maxStars: 6, created: null }, undefined, NOW), [
    { minStars: 5, maxStars: 5, created: null },
    { minStars: 6, maxStars: 6, created: null },
  ]);
});

test('splitSlice falls back to creation dates for a single star count', () => {
  assert.deepEqual(splitSlice({ minStars: 3, maxStars: 3, created: { from: '2020-01-01', to: '2020-01-04' } }, 3, NOW), [
    { minStars: 3, maxStars: 3, created: { from: '2020-01-01', to: '2020-01-02' } },
    { minStars: 3, maxStars: 3, created: { from: '2020-01-03', to: '2020-01-04' } },
  ]);
  assert.equal(splitSlice({ minStars: 3, maxStars: 3, created: { from: '2020-01-01', to: '2020-01-01' } }, 3, NOW), null);
  assert.equal(splitSlice({ minStars: 0, maxStars: null, created: null }, undefined, NOW), null);
});

test('collects every repo of a search far larger than the 1000-result cap', async () => {
  const items = Array.from({ length: 4500 }, (_, index) => repoItem({ id: index + 1, stargazers_count: index % 900 }));
  const client = fakeRepoClient(items);

  const { repos, truncated } = await collectRepos(client, {}, { now: NOW });

  assert.equal(truncated, false);
  assert.equal(repos.length, 4500);
  assert.equal(new Set(repos.map((repo) => repo.id)).size, 4500);
  assert.equal(repos[0].stars, 899);
  assert.equal(repos.at(-1).stars, 0);
});

test('splits by creation date when one star count alone exceeds the cap', async () => {
  const items = Array.from({ length: 2600 }, (_, index) =>
    repoItem({ id: index + 1, stargazers_count: 7, created_at: day(index % 1300) }),
  );
  const client = fakeRepoClient(items);

  const { repos, truncated } = await collectRepos(client, { minStars: 7, maxStars: 7 }, { now: NOW });

  assert.equal(truncated, false);
  assert.equal(repos.length, 2600);
  assert.ok(client.queries.some((query) => /created:/.test(query)));
});

test('reports truncation when a slice cannot be narrowed any further', async () => {
  const items = Array.from({ length: 1200 }, (_, index) =>
    repoItem({ id: index + 1, stargazers_count: 7, created_at: day(0) }),
  );

  const { repos, truncated } = await collectRepos(fakeRepoClient(items), {}, { now: NOW });

  assert.equal(truncated, true);
  assert.equal(repos.length, 1000);
});

test('max returns the most-starred repos and stops early', async () => {
  const items = Array.from({ length: 4500 }, (_, index) => repoItem({ id: index + 1, stargazers_count: index }));
  const client = fakeRepoClient(items);
  const progress = [];

  const { repos } = await collectRepos(client, {}, { max: 250, now: NOW, onProgress: (step) => progress.push(step.collected) });

  assert.equal(repos.length, 250);
  assert.deepEqual(repos.slice(0, 3).map((repo) => repo.stars), [4499, 4498, 4497]);
  assert.equal(repos.at(-1).stars, 4250);
  assert.ok(client.queries.length < 12, `used ${client.queries.length} requests`);
  assert.ok(progress.length > 0);
});

test('skips repos without a license unless requireLicense is false', async () => {
  const items = [repoItem({ id: 1 }), repoItem({ id: 2, license: null })];

  const licensed = await collectRepos(fakeRepoClient(items), {}, { now: NOW });
  assert.deepEqual(licensed.repos.map((repo) => repo.id), [1]);

  const everything = await collectRepos(fakeRepoClient(items), { requireLicense: false }, { now: NOW });
  assert.equal(everything.repos.length, 2);
});
