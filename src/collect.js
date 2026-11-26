// Collects more repositories than a single search can return, by slicing the
// query into star ranges (and creation-date ranges when one star count alone
// still has too many repos) that each fit under GitHub's 1000-result cap.

import { buildRepoQuery, toDateString } from './query.js';
import { MAX_PER_PAGE, SEARCH_RESULT_CAP, simplifyRepo } from './search.js';

const FIRST_REPO_DATE = '2008-01-01';
const DAY_MS = 24 * 60 * 60 * 1000;

function addDays(dateString, days) {
  return toDateString(new Date(Date.parse(`${dateString}T00:00:00Z`) + days * DAY_MS));
}

/**
 * Splits a slice in two, lower half first. Returns null when it cannot be split further.
 * `topStars` is the highest star count in the slice, used when it has no upper bound.
 */
export function splitSlice(slice, topStars, now = new Date()) {
  const low = slice.minStars ?? 0;
  const high = slice.maxStars ?? topStars;
  if (high == null) return null;

  if (high > low) {
    // Star counts are heavy-tailed, so split at the geometric midpoint.
    const middle = Math.min(Math.max(Math.floor(Math.sqrt(Math.max(low, 1) * high)), low), high - 1);
    return [
      { ...slice, minStars: low, maxStars: middle },
      { ...slice, minStars: middle + 1, maxStars: high },
    ];
  }

  const from = slice.created?.from ?? FIRST_REPO_DATE;
  const to = slice.created?.to ?? toDateString(now);
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
  if (days < 1) return null;
  const middle = addDays(from, Math.floor(days / 2));
  return [
    { ...slice, minStars: low, maxStars: high, created: { from, to: middle } },
    { ...slice, minStars: low, maxStars: high, created: { from: addDays(middle, 1), to } },
  ];
}

/**
 * @param {import('./github.js').GitHubClient} client
 * @param {object} opts same options as buildRepoQuery, plus requireLicense
 * @param {object} [settings]
 * @param {number} [settings.max] stop after this many repositories
 * @param {(progress: {collected: number, query: string}) => void} [settings.onProgress]
 * @returns {Promise<{repos: object[], truncated: boolean}>} repos sorted by stars, highest first.
 *   `truncated` is true when some slice could not be narrowed below the cap, so repos were missed.
 */
export async function collectRepos(client, opts = {}, { max = Infinity, onProgress, now = new Date() } = {}) {
  const found = new Map();
  let truncated = false;

  const keep = (items) => {
    for (const item of items) {
      const repo = simplifyRepo(item);
      if (opts.requireLicense === false || repo.license) found.set(repo.id, repo);
    }
  };

  // A stack, with the higher-star half pushed last, so slices are visited from most to least starred.
  const pending = [{ minStars: opts.minStars ?? 0, maxStars: opts.maxStars ?? null, created: opts.created ?? null }];

  while (pending.length && found.size < max) {
    const slice = pending.pop();
    const query = buildRepoQuery({ ...opts, ...slice }, now);
    const search = (page) => client.searchRepos(query, { sort: 'stars', perPage: MAX_PER_PAGE, page });

    const first = await search(1);
    if (first.total_count > SEARCH_RESULT_CAP) {
      const halves = splitSlice(slice, first.items[0]?.stargazers_count, now);
      if (halves) {
        pending.push(...halves);
        continue;
      }
      truncated = true;
    }

    keep(first.items);
    onProgress?.({ collected: found.size, query });
    const pages = Math.ceil(Math.min(first.total_count, SEARCH_RESULT_CAP) / MAX_PER_PAGE);
    for (let page = 2; page <= pages && found.size < max; page++) {
      const next = await search(page);
      if (!next.items.length) break;
      keep(next.items);
      onProgress?.({ collected: found.size, query });
    }
  }

  const repos = [...found.values()].sort((a, b) => b.stars - a.stars).slice(0, max);
  return { repos, truncated };
}
