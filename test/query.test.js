import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildIssueQuery, buildRepoQuery, rangeQualifier } from '../src/query.js';

const NOW = new Date('2026-11-26T12:00:00Z');

test('an empty repo search still excludes archived and private repos', () => {
  assert.equal(buildRepoQuery({}, NOW), 'archived:false is:public');
});

test('repo query combines every filter', () => {
  const query = buildRepoQuery(
    {
      keywords: '  static site generator ',
      language: 'Jupyter Notebook',
      topics: ['Machine Learning', 'cli'],
      license: 'MIT',
      minStars: 100,
      maxStars: 5000,
      pushedWithinDays: 30,
      goodFirstIssues: true,
      helpWanted: true,
    },
    NOW,
  );
  assert.equal(
    query,
    'static site generator language:"Jupyter Notebook" topic:machine-learning topic:cli license:mit ' +
      'stars:100..5000 pushed:>=2026-10-27 good-first-issues:>0 help-wanted-issues:>0 archived:false is:public',
  );
});

test('topics can be given as a comma-separated string', () => {
  assert.match(buildRepoQuery({ topics: 'cli, web , ' }, NOW), /^topic:cli topic:web /);
});

test('star bounds', () => {
  assert.match(buildRepoQuery({ minStars: 50 }, NOW), /stars:>=50/);
  assert.match(buildRepoQuery({ maxStars: 50 }, NOW), /stars:<=50/);
  assert.match(buildRepoQuery({ minStars: 0, maxStars: 632 }, NOW), /stars:0\.\.632/);
  assert.match(buildRepoQuery({ minStars: 7, maxStars: 7 }, NOW), /stars:7 /);
  assert.doesNotMatch(buildRepoQuery({ minStars: 0 }, NOW), /stars:/);
});

test('forks and archived repos are opt-in', () => {
  const query = buildRepoQuery({ includeForks: true, includeArchived: true }, NOW);
  assert.equal(query, 'fork:true is:public');
});

test('created range is passed through', () => {
  const query = buildRepoQuery({ created: { from: '2020-01-01', to: '2020-06-30' } }, NOW);
  assert.match(query, /created:2020-01-01\.\.2020-06-30/);
});

test('rangeQualifier', () => {
  assert.equal(rangeQualifier(1, 9), '1..9');
  assert.equal(rangeQualifier(4, 4), '4');
  assert.equal(rangeQualifier(3, null), '>=3');
  assert.equal(rangeQualifier(undefined, 3), '<=3');
  assert.equal(rangeQualifier(null, null), null);
});

test('issue query for one repo matches any of the labels', () => {
  const query = buildIssueQuery({ repo: 'vercel/next.js', labels: ['good first issue', 'help wanted'] }, NOW);
  assert.equal(query, 'repo:vercel/next.js is:issue is:open label:"good first issue","help wanted" no:assignee');
});

test('issue query across GitHub', () => {
  const query = buildIssueQuery(
    { keywords: 'docs', language: 'go', labels: 'bug', includeAssigned: true, updatedWithinDays: 7 },
    NOW,
  );
  assert.equal(query, 'docs is:issue is:open label:"bug" language:go updated:>=2026-11-19 archived:false');
});
