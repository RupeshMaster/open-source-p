import { formatCount, timeAgo } from '../src/format.js';
import { GitHubClient, RateLimitError } from '../src/github.js';
import { findIssues, searchRepoPage } from '../src/search.js';

const PAGE_SIZE = 30;
const ISSUE_LIMIT = 8;
const ISSUE_LABELS = ['good first issue', 'help wanted'];
const TOKEN_KEY = 'open-source-finder.token';

const form = document.querySelector('#search-form');
const statusLine = document.querySelector('#status');
const results = document.querySelector('#results');
const loadMore = document.querySelector('#load-more');
const tokenInput = document.querySelector('#token');

let current = { opts: null, page: 0, shown: 0, total: 0 };
let latestSearch = 0;

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

function link(href, text, props = {}) {
  // API data is untrusted: only ever link to GitHub itself.
  const safe = typeof href === 'string' && href.startsWith('https://github.com/');
  return el('a', { ...props, href: safe ? href : 'https://github.com/', target: '_blank', rel: 'noopener', text });
}

function storedToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

function client() {
  return new GitHubClient({ token: tokenInput.value.trim() });
}

function describeError(error) {
  if (error instanceof RateLimitError) {
    const seconds = Math.ceil(error.retryAfterMs / 1000);
    const hint = tokenInput.value.trim() ? '' : ' Adding a GitHub token below raises the limit.';
    return `GitHub's search limit was reached. Try again in about ${seconds} seconds.${hint}`;
  }
  if (error?.status === 401) return 'GitHub rejected the token. Check it, or clear the token field.';
  if (error instanceof TypeError) return 'Could not reach GitHub. Check your connection and try again.';
  return error?.message ?? 'Something went wrong.';
}

function readForm() {
  const data = new FormData(form);
  const text = (name) => String(data.get(name) ?? '').trim();
  const minStars = Number.parseInt(text('minStars'), 10);
  return {
    keywords: text('q'),
    language: text('language'),
    topics: text('topics'),
    license: text('license'),
    minStars: Number.isFinite(minStars) && minStars > 0 ? minStars : undefined,
    pushedWithinDays: Number(text('pushed')) || undefined,
    sort: text('sort') || 'stars',
    goodFirstIssues: data.has('gfi'),
    helpWanted: data.has('helpWanted'),
  };
}

function formToUrl() {
  const params = new URLSearchParams();
  for (const [name, value] of new FormData(form)) {
    if (String(value).trim() && !(name === 'sort' && value === 'stars')) params.set(name, String(value).trim());
  }
  const search = params.toString();
  history.replaceState(null, '', search ? `?${search}` : location.pathname);
}

function urlToForm() {
  const params = new URLSearchParams(location.search);
  if (![...params.keys()].length) return false;
  for (const field of form.elements) {
    if (!field.name) continue;
    if (field.type === 'checkbox') field.checked = params.has(field.name);
    else if (params.has(field.name)) field.value = params.get(field.name);
  }
  return true;
}

function issueItem(issue) {
  const meta = `#${issue.number} · updated ${timeAgo(issue.updatedAt)} · ${issue.comments} comment${issue.comments === 1 ? '' : 's'}`;
  return el('li', {}, [link(issue.url, issue.title), el('span', { class: 'issue-meta', text: meta })]);
}

async function toggleIssues(repo, button, panel) {
  if (!panel.hidden) {
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    return;
  }
  panel.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  if (panel.dataset.loaded) return;

  panel.replaceChildren(el('p', { class: 'muted', text: 'Looking for issues…' }));
  try {
    const { issues, total } = await findIssues(client(), { repo: repo.fullName, labels: ISSUE_LABELS }, { limit: ISSUE_LIMIT });
    const allIssues = link(`${repo.url}/issues`, 'Browse all open issues');
    if (!issues.length) {
      panel.replaceChildren(
        el('p', { class: 'muted' }, ['No unassigned issues are labelled “good first issue” or “help wanted” right now. ', allIssues, '.']),
      );
    } else {
      const more = total > issues.length ? `Showing ${issues.length} of ${total}. ` : '';
      panel.replaceChildren(el('ul', { class: 'issues' }, issues.map(issueItem)), el('p', { class: 'muted' }, [more, allIssues, '.']));
    }
    panel.dataset.loaded = 'true';
  } catch (error) {
    panel.replaceChildren(el('p', { class: 'error', text: describeError(error) }));
  }
}

function repoCard(repo) {
  const facts = [
    `★ ${formatCount(repo.stars)}`,
    `${formatCount(repo.forks)} forks`,
    repo.language,
    repo.license,
    `updated ${timeAgo(repo.pushedAt)}`,
  ].filter(Boolean);

  const panel = el('div', { class: 'issue-panel' });
  panel.hidden = true;
  const button = el('button', { type: 'button', class: 'secondary', 'aria-expanded': 'false', text: 'Issues to work on' });
  button.addEventListener('click', () => toggleIssues(repo, button, panel));

  return el('li', { class: 'repo' }, [
    el('h2', {}, [link(repo.url, repo.fullName)]),
    repo.description ? el('p', { class: 'description', text: repo.description }) : '',
    el('p', { class: 'facts', text: facts.join(' · ') }),
    repo.topics.length
      ? el('ul', { class: 'topics', 'aria-label': 'Topics' }, repo.topics.slice(0, 8).map((topic) => el('li', { text: topic })))
      : '',
    button,
    panel,
  ]);
}

async function loadPage(page) {
  const searchId = ++latestSearch;
  const firstPage = page === 1;
  loadMore.disabled = true;
  statusLine.className = 'status';
  statusLine.textContent = 'Searching GitHub…';

  try {
    const result = await searchRepoPage(client(), current.opts, { page, perPage: PAGE_SIZE });
    if (searchId !== latestSearch) return;

    if (firstPage) results.replaceChildren();
    results.append(...result.repos.map(repoCard));
    current.page = page;
    current.shown += result.repos.length;
    current.total = result.total;

    loadMore.hidden = !result.hasMore;
    if (!current.shown && !result.hasMore) statusLine.textContent = 'No projects matched. Try loosening the filters.';
    else statusLine.textContent = `Showing ${current.shown} of about ${result.total.toLocaleString()} matching projects.`;
  } catch (error) {
    if (searchId !== latestSearch) return;
    statusLine.className = 'status error';
    statusLine.textContent = describeError(error);
    loadMore.hidden = firstPage;
  } finally {
    if (searchId === latestSearch) loadMore.disabled = false;
  }
}

function startSearch() {
  current = { opts: readForm(), page: 0, shown: 0, total: 0 };
  formToUrl();
  loadMore.hidden = true;
  loadPage(1);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  startSearch();
});

loadMore.addEventListener('click', () => loadPage(current.page + 1));

tokenInput.value = storedToken();
tokenInput.addEventListener('change', () => {
  try {
    const token = tokenInput.value.trim();
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage can be unavailable (private mode); the token still works for this visit.
  }
});

if (!urlToForm()) form.elements.gfi.checked = true;
startSearch();
