import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findIssues, findRepos, searchRepoPage, simplifyIssue, simplifyRepo } from '../src/search.js';
import { fakeRepoClient, issueItem, repoItem } from './helpers.js';

test('simplifyRepo keeps the fields the tools show', () => {
  assert.deepEqual(simplifyRepo(repoItem({ id: 7, homepage: '' })), {
    id: 7,
    fullName: 'owner/repo-7',
    url: 'https://github.com/owner/repo-7',
    description: 'Repository 7',
    stars: 10,
    forks: 2,
    openIssues: 3,
    language: 'JavaScript',
    license: 'MIT',
    topics: ['cli'],
    pushedAt: '2026-11-20T00:00:00Z',
    createdAt: '2020-01-01T00:00:00Z',
    homepage: null,
    archived: false,
    fork: false,
  });
});

test('simplifyRepo tolerates missing description and license', () => {
  const repo = simplifyRepo(repoItem({ description: null, license: null }));
  assert.equal(repo.description, '');
  assert.equal(repo.license, null);
});

test('simplifyRepo names a license GitHub could not classify', () => {
  const repo = simplifyRepo(repoItem({ license: { key: 'other', spdx_id: 'NOASSERTION', name: 'Other' } }));
  assert.equal(repo.license, 'Other license');
});

test('simplifyIssue derives the repo from the API url', () => {
  const issue = simplifyIssue(issueItem({ number: 12 }));
  assert.equal(issue.repo, 'owner/repo');
  assert.deepEqual(issue.labels, ['good first issue']);
});

test('searchRepoPage drops repos without a license unless asked not to', async () => {
  const items = [repoItem({ id: 1 }), repoItem({ id: 2, license: null }), repoItem({ id: 3 })];

  const licensed = await searchRepoPage(fakeRepoClient(items), {});
  assert.deepEqual(licensed.repos.map((repo) => repo.id), [1, 3]);
  assert.equal(licensed.total, 3);
  assert.equal(licensed.hasMore, false);

  const everything = await searchRepoPage(fakeRepoClient(items), { requireLicense: false });
  assert.equal(everything.repos.length, 3);
});

test('findRepos keeps paging until it has enough licensed repos', async () => {
  // Every other repo has no license, so 10 results need more than one page of 10.
  const items = Array.from({ length: 60 }, (_, index) =>
    repoItem({ id: index + 1, stargazers_count: 100 - index, license: index % 2 ? null : { spdx_id: 'MIT' } }),
  );
  const client = fakeRepoClient(items);

  const { repos, total } = await findRepos(client, {}, { limit: 10 });

  assert.equal(repos.length, 10);
  assert.equal(total, 60);
  assert.equal(client.queries.length, 2);
  assert.ok(repos.every((repo) => repo.license === 'MIT'));
});

test('findRepos stops when the results run out', async () => {
  const client = fakeRepoClient([repoItem({ id: 1 }), repoItem({ id: 2 })]);
  const { repos } = await findRepos(client, {}, { limit: 50 });
  assert.equal(repos.length, 2);
  assert.equal(client.queries.length, 1);
});

test('findIssues sorts by most recently updated and applies the limit', async () => {
  const calls = [];
  const client = {
    async searchIssues(query, options) {
      calls.push({ query, options });
      return { total_count: 3, items: [issueItem({ number: 1 }), issueItem({ number: 2 }), issueItem({ number: 3 })] };
    },
  };

  const { issues, total, query } = await findIssues(client, { repo: 'owner/repo', labels: ['help wanted'] }, { limit: 2 });

  assert.equal(total, 3);
  assert.deepEqual(issues.map((issue) => issue.number), [1, 2]);
  assert.equal(query, 'repo:owner/repo is:issue is:open label:"help wanted" no:assignee');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.sort, 'updated');
});
