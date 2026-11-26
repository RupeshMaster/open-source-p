// Search helpers on top of GitHubClient. Runs in both Node and the browser.

import { buildIssueQuery, buildRepoQuery } from './query.js';

// GitHub's search API never returns more than the first 1000 results of a query.
export const SEARCH_RESULT_CAP = 1000;
export const MAX_PER_PAGE = 100;

function licenseName(license) {
  if (!license) return null;
  // GitHub reports NOASSERTION when a license file exists but it cannot tell which license it is.
  if (license.spdx_id && license.spdx_id !== 'NOASSERTION') return license.spdx_id;
  return 'Other license';
}

export function simplifyRepo(item) {
  return {
    id: item.id,
    fullName: item.full_name,
    url: item.html_url,
    description: item.description ?? '',
    stars: item.stargazers_count ?? 0,
    forks: item.forks_count ?? 0,
    openIssues: item.open_issues_count ?? 0,
    language: item.language ?? null,
    license: licenseName(item.license),
    topics: item.topics ?? [],
    pushedAt: item.pushed_at ?? null,
    createdAt: item.created_at ?? null,
    homepage: item.homepage || null,
    archived: Boolean(item.archived),
    fork: Boolean(item.fork),
  };
}

export function simplifyIssue(item) {
  return {
    id: item.id,
    number: item.number,
    title: item.title,
    url: item.html_url,
    repo: (item.repository_url ?? '').split('/repos/')[1] ?? '',
    labels: (item.labels ?? []).map((label) => (typeof label === 'string' ? label : label.name)),
    comments: item.comments ?? 0,
    createdAt: item.created_at ?? null,
    updatedAt: item.updated_at ?? null,
  };
}

function repoSort(opts) {
  return opts.sort ?? ((opts.keywords ?? '').trim() ? 'best-match' : 'stars');
}

/**
 * One page of repository results. Repos without a detected license are dropped
 * unless opts.requireLicense is false, so a page can hold fewer than perPage repos.
 */
export async function searchRepoPage(client, opts = {}, { page = 1, perPage = 50, now } = {}) {
  const query = buildRepoQuery(opts, now);
  const data = await client.searchRepos(query, { sort: repoSort(opts), perPage, page });
  const all = data.items.map(simplifyRepo);
  const repos = opts.requireLicense === false ? all : all.filter((repo) => repo.license);
  const reachable = Math.min(data.total_count, SEARCH_RESULT_CAP);
  return {
    query,
    total: data.total_count,
    repos,
    hasMore: all.length > 0 && page * perPage < reachable,
  };
}

/** Pages through results until `limit` repositories are found or the results run out. */
export async function findRepos(client, opts = {}, { limit = 30, now } = {}) {
  const perPage = Math.min(MAX_PER_PAGE, Math.max(limit, 1));
  const repos = [];
  let query = '';
  let total = 0;
  for (let page = 1; repos.length < limit; page++) {
    const result = await searchRepoPage(client, opts, { page, perPage, now });
    ({ query, total } = result);
    repos.push(...result.repos);
    if (!result.hasMore) break;
  }
  return { query, total, repos: repos.slice(0, limit) };
}

/** Open issues matching the options, most recently updated first. */
export async function findIssues(client, opts = {}, { limit = 30, now } = {}) {
  const query = buildIssueQuery(opts, now);
  const perPage = Math.min(MAX_PER_PAGE, Math.max(limit, 1));
  const issues = [];
  let total = 0;
  for (let page = 1; issues.length < limit; page++) {
    const data = await client.searchIssues(query, { sort: opts.sort ?? 'updated', perPage, page });
    total = data.total_count;
    issues.push(...data.items.map(simplifyIssue));
    if (!data.items.length || page * perPage >= Math.min(total, SEARCH_RESULT_CAP)) break;
  }
  return { query, total, issues: issues.slice(0, limit) };
}
