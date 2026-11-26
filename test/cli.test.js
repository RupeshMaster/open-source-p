import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { run } from '../src/cli.js';
import { RateLimitError } from '../src/github.js';
import { fakeRepoClient, issueItem, memoryStream, repoItem } from './helpers.js';

function io(client, env = {}) {
  const stdout = memoryStream();
  const stderr = memoryStream();
  return { stdout, stderr, env, client };
}

test('no command prints help', async () => {
  const streams = io();
  assert.equal(await run([], streams), 0);
  assert.match(streams.stdout.text, /Usage:/);
});

test('unknown commands and options exit with a usage error', async () => {
  const unknownCommand = io();
  assert.equal(await run(['frobnicate'], unknownCommand), 2);
  assert.match(unknownCommand.stderr.text, /Unknown command "frobnicate"/);

  const unknownOption = io();
  assert.equal(await run(['search', '--nope'], unknownOption), 2);
  assert.match(unknownOption.stderr.text, /--help/);

  const badNumber = io(fakeRepoClient([]));
  assert.equal(await run(['search', '--min-stars', 'lots'], badNumber), 2);
  assert.match(badNumber.stderr.text, /--min-stars needs a whole number/);

  const badSort = io(fakeRepoClient([]));
  assert.equal(await run(['search', '--sort', 'vibes'], badSort), 2);
});

test('search turns flags into a GitHub query and lists the results', async () => {
  const client = fakeRepoClient([repoItem({ id: 1, stargazers_count: 900 }), repoItem({ id: 2, stargazers_count: 700 })]);
  const streams = io(client);

  const code = await run(
    ['search', 'web', 'framework', '-l', 'rust', '-t', 'http', '-t', 'async', '--min-stars', '500', '--good-first-issues'],
    streams,
  );

  assert.equal(code, 0);
  assert.deepEqual(client.queries, [
    'web framework language:rust topic:http topic:async stars:>=500 good-first-issues:>0 archived:false is:public',
  ]);
  assert.match(streams.stdout.text, /1\. owner\/repo-1 {2}★ 900/);
  assert.match(streams.stdout.text, /Showing 2 of about 2 matching projects\./);
});

test('search --json and --limit', async () => {
  const client = fakeRepoClient(Array.from({ length: 5 }, (_, index) => repoItem({ id: index + 1 })));
  const streams = io(client);

  assert.equal(await run(['search', '--json', '--limit', '2'], streams), 0);

  const repos = JSON.parse(streams.stdout.text);
  assert.equal(repos.length, 2);
  assert.equal(repos[0].fullName, 'owner/repo-1');
});

test('search with no matches says so', async () => {
  const streams = io(fakeRepoClient([]));
  assert.equal(await run(['search', 'nothing'], streams), 0);
  assert.match(streams.stdout.text, /No projects matched/);
});

test('issues treats owner/name as a repo and anything else as keywords', async () => {
  const queries = [];
  const client = {
    async searchIssues(query) {
      queries.push(query);
      return { total_count: 1, items: [issueItem({ number: 5, title: 'Add a flag' })] };
    },
  };

  const forRepo = io(client);
  assert.equal(await run(['issues', 'vercel/next.js'], forRepo), 0);
  assert.match(forRepo.stdout.text, /1\. Add a flag\n {3}owner\/repo#5/);

  assert.equal(await run(['issues', 'dark', 'mode', '-l', 'go', '--label', 'bug', '--include-assigned'], io(client)), 0);

  assert.deepEqual(queries, [
    'repo:vercel/next.js is:issue is:open label:"good first issue","help wanted" no:assignee',
    'dark mode is:issue is:open label:"bug" language:go archived:false',
  ]);
});

test('collect writes CSV when the output file ends in .csv', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'osp-test-'));
  try {
    const out = path.join(dir, 'repos.csv');
    const client = fakeRepoClient(Array.from({ length: 150 }, (_, index) => repoItem({ id: index + 1, stargazers_count: index })));
    const streams = io(client);

    assert.equal(await run(['collect', '--max', '120', '--out', out], streams), 0);

    const lines = (await readFile(out, 'utf8')).trimEnd().split('\n');
    assert.equal(lines.length, 121);
    assert.match(lines[0], /^full_name,url,/);
    assert.match(lines[1], /^owner\/repo-150,/);
    assert.match(streams.stderr.text, /Saved 120 projects to /);
    assert.equal(client.waitOnRateLimit, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('collect prints JSON when no output file is given', async () => {
  const streams = io(fakeRepoClient([repoItem({ id: 1 })]));
  assert.equal(await run(['collect'], streams), 0);
  assert.equal(JSON.parse(streams.stdout.text).length, 1);
});

test('a rate limit error explains how long to wait and suggests a token', async () => {
  const client = {
    async searchRepos() {
      throw new RateLimitError('limited', { status: 403, retryAfterMs: 42_000 });
    },
  };

  const withoutToken = io(client);
  assert.equal(await run(['search'], withoutToken), 1);
  assert.match(withoutToken.stderr.text, /Try again in about 42s\. Set GITHUB_TOKEN/);

  const withToken = io(client, { GITHUB_TOKEN: 'abc' });
  assert.equal(await run(['search'], withToken), 1);
  assert.doesNotMatch(withToken.stderr.text, /Set GITHUB_TOKEN/);
});
