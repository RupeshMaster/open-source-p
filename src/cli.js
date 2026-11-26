import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { collectRepos } from './collect.js';
import { formatIssueList, formatRepoList, toCsv } from './format.js';
import { GitHubClient, GitHubError, RateLimitError } from './github.js';
import { findIssues, findRepos } from './search.js';

const VERSION = '0.1.0';
const DEFAULT_ISSUE_LABELS = ['good first issue', 'help wanted'];

const HELP = `osp — find open-source projects on GitHub, and issues in them you can work on.

Usage:
  osp search  [keywords] [filters]            List matching projects
  osp issues  [owner/repo | keywords]         List open issues that welcome contributors
  osp collect [keywords] [filters] --out FILE Save a large set of projects to JSON or CSV
  osp web     [--port 4173]                   Serve the search page on this computer

Project filters (search, collect):
  -l, --language <name>      Main language, e.g. python, "jupyter notebook"
  -t, --topic <topic>        Topic; repeat to require several
      --license <key>        Exact license, e.g. mit, apache-2.0, gpl-3.0
      --min-stars <n>        At least this many stars
      --max-stars <n>        At most this many stars
      --pushed-within <days> Had a push in the last N days
      --good-first-issues    Has open "good first issue" issues
      --help-wanted          Has open "help wanted" issues
      --any-license          Also include repos with no detected license
      --include-forks        Also include forks
      --include-archived     Also include archived repos

search:
      --sort <field>         stars, forks, updated, help-wanted-issues or best-match
  -n, --limit <n>            How many to show (default 20)
      --json | --csv         Machine-readable output

issues:
  -l, --language <name>      Language of the project the issue is in
      --label <name>         Label to match; repeat for any-of
                             (default: "good first issue" or "help wanted")
      --include-assigned     Also include issues that already have an assignee
  -n, --limit <n>            How many to show (default 20)
      --json                 Machine-readable output

collect:
      --max <n>              Stop after this many projects (default 1000)
  -o, --out <file>           Output file; .csv writes CSV, anything else JSON.
                             Without it, JSON is printed.

Set GITHUB_TOKEN (or GH_TOKEN) to raise GitHub's search limit from 10 to 30
requests a minute. A token with no scopes is enough.

Examples:
  osp search --language rust --good-first-issues --min-stars 500
  osp search "static site generator" --pushed-within 30
  osp issues --language go
  osp issues vercel/next.js
  osp collect --topic machine-learning --min-stars 1000 --max 5000 --out ml.csv
`;

const OPTIONS = {
  language: { type: 'string', short: 'l' },
  topic: { type: 'string', short: 't', multiple: true },
  license: { type: 'string' },
  'min-stars': { type: 'string' },
  'max-stars': { type: 'string' },
  'pushed-within': { type: 'string' },
  'good-first-issues': { type: 'boolean' },
  'help-wanted': { type: 'boolean' },
  'any-license': { type: 'boolean' },
  'include-forks': { type: 'boolean' },
  'include-archived': { type: 'boolean' },
  'include-assigned': { type: 'boolean' },
  label: { type: 'string', multiple: true },
  sort: { type: 'string' },
  limit: { type: 'string', short: 'n' },
  max: { type: 'string' },
  out: { type: 'string', short: 'o' },
  port: { type: 'string' },
  json: { type: 'boolean' },
  csv: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

const REPO_SORTS = ['stars', 'forks', 'updated', 'help-wanted-issues', 'best-match'];

class UsageError extends Error {}

function wholeNumber(values, name, fallback) {
  const raw = values[name];
  if (raw == null) return fallback;
  if (!/^\d+$/.test(raw)) throw new UsageError(`--${name} needs a whole number, got "${raw}"`);
  return Number(raw);
}

function repoOptions(values, positionals) {
  if (values.sort && !REPO_SORTS.includes(values.sort)) {
    throw new UsageError(`--sort must be one of: ${REPO_SORTS.join(', ')}`);
  }
  return {
    keywords: positionals.join(' '),
    language: values.language,
    topics: values.topic,
    license: values.license,
    minStars: wholeNumber(values, 'min-stars'),
    maxStars: wholeNumber(values, 'max-stars'),
    pushedWithinDays: wholeNumber(values, 'pushed-within'),
    goodFirstIssues: values['good-first-issues'],
    helpWanted: values['help-wanted'],
    includeForks: values['include-forks'],
    includeArchived: values['include-archived'],
    requireLicense: !values['any-license'],
    sort: values.sort,
  };
}

async function search(values, positionals, { client, stdout }) {
  const limit = wholeNumber(values, 'limit', 20);
  const { repos, total } = await findRepos(client, repoOptions(values, positionals), { limit });

  if (values.json) stdout.write(`${JSON.stringify(repos, null, 2)}\n`);
  else if (values.csv) stdout.write(toCsv(repos));
  else if (!repos.length) stdout.write('No projects matched. Try loosening the filters.\n');
  else {
    stdout.write(`${formatRepoList(repos, { width: stdout.columns || 100 })}\n\n`);
    stdout.write(`Showing ${repos.length} of about ${total.toLocaleString('en-US')} matching projects.\n`);
  }
}

async function issues(values, positionals, { client, stdout }) {
  const limit = wholeNumber(values, 'limit', 20);
  const isRepo = positionals.length === 1 && /^[\w.-]+\/[\w.-]+$/.test(positionals[0]);
  const { issues: found, total } = await findIssues(
    client,
    {
      repo: isRepo ? positionals[0] : undefined,
      keywords: isRepo ? '' : positionals.join(' '),
      language: values.language,
      labels: values.label?.length ? values.label : DEFAULT_ISSUE_LABELS,
      includeAssigned: values['include-assigned'],
    },
    { limit },
  );

  if (values.json) stdout.write(`${JSON.stringify(found, null, 2)}\n`);
  else if (!found.length) stdout.write('No open issues matched. Try another --label or --include-assigned.\n');
  else {
    stdout.write(`${formatIssueList(found, { width: stdout.columns || 100 })}\n\n`);
    stdout.write(`Showing ${found.length} of about ${total.toLocaleString('en-US')} matching issues.\n`);
  }
}

async function collect(values, positionals, { client, stdout, stderr }) {
  const max = wholeNumber(values, 'max', 1000);
  client.waitOnRateLimit = true;
  // Just under GitHub's search limit (30 a minute with a token, 10 without), spread evenly.
  client.minIntervalMs = client.token ? 2100 : 6100;
  client.onWait = (waitMs) => stderr.write(`Rate limit reached, waiting ${Math.ceil(waitMs / 1000)}s…\n`);

  const { repos, truncated } = await collectRepos(client, repoOptions(values, positionals), {
    max,
    onProgress: ({ collected }) => stderr.write(`Collected ${Math.min(collected, max)} projects…\n`),
  });

  const asCsv = values.csv || values.out?.toLowerCase().endsWith('.csv');
  const output = asCsv ? toCsv(repos) : `${JSON.stringify(repos, null, 2)}\n`;
  if (values.out) {
    await writeFile(values.out, output);
    stderr.write(`Saved ${repos.length} projects to ${values.out}\n`);
  } else {
    stdout.write(output);
  }
  if (truncated) {
    stderr.write('Some results were left out: part of this search is too large for GitHub to list in full.\n');
  }
}

async function web(values, _positionals, { stdout }) {
  const { createStaticServer } = await import('./server.js');
  const port = wholeNumber(values, 'port', 4173);
  const server = createStaticServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  stdout.write(`Open-source finder is running at http://localhost:${port}\nPress Ctrl+C to stop.\n`);
  await new Promise((resolve) => server.once('close', resolve));
}

const COMMANDS = { search, issues, collect, web };

/** Runs the CLI and resolves to the process exit code. */
export async function run(argv, { stdout = process.stdout, stderr = process.stderr, env = process.env, client } = {}) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    stderr.write(`${error.message}\nRun "osp --help" for usage.\n`);
    return 2;
  }

  const { values, positionals } = parsed;
  if (values.version) {
    stdout.write(`${VERSION}\n`);
    return 0;
  }
  const [command, ...rest] = positionals;
  if (values.help || !command) {
    stdout.write(HELP);
    return 0;
  }
  if (!Object.hasOwn(COMMANDS, command)) {
    stderr.write(`Unknown command "${command}".\nRun "osp --help" for usage.\n`);
    return 2;
  }

  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  const github = client ?? new GitHubClient({ token, userAgent: `open-source-finder/${VERSION}` });

  try {
    await COMMANDS[command](values, rest, { client: github, stdout, stderr });
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      stderr.write(`${error.message}\nRun "osp --help" for usage.\n`);
      return 2;
    }
    if (error instanceof RateLimitError) {
      const seconds = Math.ceil(error.retryAfterMs / 1000);
      const hint = token ? '' : ' Set GITHUB_TOKEN to get a higher limit.';
      stderr.write(`GitHub's rate limit was reached. Try again in about ${seconds}s.${hint}\n`);
      return 1;
    }
    if (error instanceof GitHubError) {
      stderr.write(`${error.message}\n`);
      return 1;
    }
    if (error?.code === 'EADDRINUSE') {
      stderr.write('That port is already in use. Pick another with --port.\n');
      return 1;
    }
    if (error instanceof TypeError && error.message === 'fetch failed') {
      stderr.write(`Could not reach GitHub: ${error.cause?.message ?? 'network error'}\n`);
      return 1;
    }
    throw error;
  }
}
