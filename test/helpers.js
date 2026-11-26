export function repoItem(overrides = {}) {
  const id = overrides.id ?? 1;
  return {
    id,
    full_name: `owner/repo-${id}`,
    html_url: `https://github.com/owner/repo-${id}`,
    description: `Repository ${id}`,
    stargazers_count: 10,
    forks_count: 2,
    open_issues_count: 3,
    language: 'JavaScript',
    license: { key: 'mit', spdx_id: 'MIT', name: 'MIT License' },
    topics: ['cli'],
    pushed_at: '2026-11-20T00:00:00Z',
    created_at: '2020-01-01T00:00:00Z',
    archived: false,
    fork: false,
    ...overrides,
  };
}

export function issueItem(overrides = {}) {
  const number = overrides.number ?? 1;
  return {
    id: 1000 + number,
    number,
    title: `Issue ${number}`,
    html_url: `https://github.com/owner/repo/issues/${number}`,
    repository_url: 'https://api.github.com/repos/owner/repo',
    labels: [{ name: 'good first issue' }],
    comments: 1,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-20T00:00:00Z',
    ...overrides,
  };
}

function parseStars(query) {
  const range = query.match(/stars:(\d+)\.\.(\d+)/);
  if (range) return [Number(range[1]), Number(range[2])];
  const atLeast = query.match(/stars:>=(\d+)/);
  if (atLeast) return [Number(atLeast[1]), Infinity];
  const atMost = query.match(/stars:<=(\d+)/);
  if (atMost) return [0, Number(atMost[1])];
  const exact = query.match(/stars:(\d+)/);
  if (exact) return [Number(exact[1]), Number(exact[1])];
  return [0, Infinity];
}

/**
 * Stands in for GitHubClient over a fixed set of repositories. Like the real
 * API it honours stars: and created: qualifiers, sorts by stars, and refuses
 * to page past the first 1000 results.
 */
export function fakeRepoClient(items) {
  const queries = [];
  return {
    queries,
    async searchRepos(query, { perPage = 30, page = 1 } = {}) {
      queries.push(query);
      const [minStars, maxStars] = parseStars(query);
      const created = query.match(/created:(\S+)\.\.(\S+)/);
      const matches = items
        .filter((item) => item.stargazers_count >= minStars && item.stargazers_count <= maxStars)
        .filter((item) => {
          const day = item.created_at.slice(0, 10);
          return !created || (day >= created[1] && day <= created[2]);
        })
        .sort((a, b) => b.stargazers_count - a.stargazers_count);
      const start = (page - 1) * perPage;
      if (start >= 1000) throw new Error('Only the first 1000 search results are available');
      return { total_count: matches.length, items: matches.slice(start, Math.min(start + perPage, 1000)) };
    },
  };
}

export function memoryStream() {
  const chunks = [];
  return {
    write: (chunk) => chunks.push(String(chunk)),
    get text() {
      return chunks.join('');
    },
  };
}
