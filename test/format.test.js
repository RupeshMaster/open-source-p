import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatCount, formatIssueList, formatRepoList, timeAgo, toCsv } from '../src/format.js';
import { simplifyIssue, simplifyRepo } from '../src/search.js';
import { issueItem, repoItem } from './helpers.js';

const NOW = new Date('2026-11-26T12:00:00Z');

test('formatCount', () => {
  assert.equal(formatCount(0), '0');
  assert.equal(formatCount(999), '999');
  assert.equal(formatCount(1000), '1k');
  assert.equal(formatCount(12_345), '12.3k');
  assert.equal(formatCount(2_500_000), '2.5M');
});

test('timeAgo', () => {
  assert.equal(timeAgo('2026-11-26T11:59:50Z', NOW), 'just now');
  assert.equal(timeAgo('2026-11-26T11:00:00Z', NOW), '1 hour ago');
  assert.equal(timeAgo('2026-11-23T12:00:00Z', NOW), '3 days ago');
  assert.equal(timeAgo('2024-11-01T12:00:00Z', NOW), '2 years ago');
  assert.equal(timeAgo(null, NOW), 'unknown');
});

test('formatRepoList shows name, facts, description and link', () => {
  const repos = [simplifyRepo(repoItem({ id: 1, stargazers_count: 12_345, description: 'A  tool\nfor things' }))];
  assert.equal(
    formatRepoList(repos, { now: NOW }),
    [
      '1. owner/repo-1  ★ 12.3k · JavaScript · MIT · pushed 6 days ago',
      '   A tool for things',
      '   https://github.com/owner/repo-1',
    ].join('\n'),
  );
});

test('formatRepoList truncates long descriptions to the width', () => {
  const repos = [simplifyRepo(repoItem({ description: 'x'.repeat(200) }))];
  const lines = formatRepoList(repos, { now: NOW, width: 40 }).split('\n');
  assert.equal(lines[1].length, 40);
  assert.ok(lines[1].endsWith('…'));
});

test('formatIssueList', () => {
  const issues = [simplifyIssue(issueItem({ number: 42, title: 'Fix the docs' }))];
  assert.equal(
    formatIssueList(issues, { now: NOW }),
    [
      '1. Fix the docs',
      '   owner/repo#42 · updated 6 days ago · 1 comment',
      '   https://github.com/owner/repo/issues/42',
    ].join('\n'),
  );
});

test('toCsv quotes commas, quotes and newlines', () => {
  const csv = toCsv([simplifyRepo(repoItem({ id: 1, description: 'Fast, "tiny"\nparser', topics: ['a', 'b'] }))]);
  const [header, ...rows] = csv.trimEnd().split('\n');
  assert.equal(header, 'full_name,url,description,stars,forks,open_issues,language,license,topics,pushed_at,created_at');
  assert.equal(
    rows.join('\n'),
    'owner/repo-1,https://github.com/owner/repo-1,"Fast, ""tiny""\nparser",10,2,3,JavaScript,MIT,a b,2026-11-20T00:00:00Z,2020-01-01T00:00:00Z',
  );
});

test('toCsv neutralises spreadsheet formulas in repository text', () => {
  const csv = toCsv([simplifyRepo(repoItem({ description: '=HYPERLINK("http://evil")' }))]);
  assert.match(csv, /,"'=HYPERLINK\(""http:\/\/evil""\)",/);
});
