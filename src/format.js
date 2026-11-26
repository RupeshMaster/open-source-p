// Text formatting shared by the CLI and the web page.

export function formatCount(value) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(value);
}

const UNITS = [
  ['year', 365 * 24 * 60 * 60 * 1000],
  ['month', 30 * 24 * 60 * 60 * 1000],
  ['day', 24 * 60 * 60 * 1000],
  ['hour', 60 * 60 * 1000],
  ['minute', 60 * 1000],
];

export function timeAgo(isoDate, now = new Date()) {
  if (!isoDate) return 'unknown';
  const elapsed = now.getTime() - Date.parse(isoDate);
  for (const [unit, size] of UNITS) {
    const amount = Math.floor(elapsed / size);
    if (amount >= 1) return `${amount} ${unit}${amount === 1 ? '' : 's'} ago`;
  }
  return 'just now';
}

function truncate(text, width) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > width ? `${flat.slice(0, Math.max(width - 1, 0))}…` : flat;
}

export function formatRepoList(repos, { now = new Date(), width = 100 } = {}) {
  const indent = ' '.repeat(String(repos.length).length + 2);
  return repos
    .map((repo, index) => {
      const number = `${index + 1}.`.padStart(indent.length - 1);
      const facts = [
        `★ ${formatCount(repo.stars)}`,
        repo.language,
        repo.license ?? 'no license',
        `pushed ${timeAgo(repo.pushedAt, now)}`,
      ].filter(Boolean);
      const lines = [`${number} ${repo.fullName}  ${facts.join(' · ')}`];
      if (repo.description) lines.push(indent + truncate(repo.description, width - indent.length));
      lines.push(indent + repo.url);
      return lines.join('\n');
    })
    .join('\n\n');
}

export function formatIssueList(issues, { now = new Date(), width = 100 } = {}) {
  const indent = ' '.repeat(String(issues.length).length + 2);
  return issues
    .map((issue, index) => {
      const number = `${index + 1}.`.padStart(indent.length - 1);
      const facts = [
        `${issue.repo}#${issue.number}`,
        `updated ${timeAgo(issue.updatedAt, now)}`,
        `${issue.comments} comment${issue.comments === 1 ? '' : 's'}`,
      ];
      return [
        `${number} ${truncate(issue.title, width - indent.length)}`,
        indent + facts.join(' · '),
        indent + issue.url,
      ].join('\n');
    })
    .join('\n\n');
}

const CSV_COLUMNS = [
  ['full_name', (repo) => repo.fullName],
  ['url', (repo) => repo.url],
  ['description', (repo) => repo.description],
  ['stars', (repo) => repo.stars],
  ['forks', (repo) => repo.forks],
  ['open_issues', (repo) => repo.openIssues],
  ['language', (repo) => repo.language ?? ''],
  ['license', (repo) => repo.license ?? ''],
  ['topics', (repo) => repo.topics.join(' ')],
  ['pushed_at', (repo) => repo.pushedAt ?? ''],
  ['created_at', (repo) => repo.createdAt ?? ''],
];

function csvCell(value) {
  let text = String(value);
  // Repository text is untrusted: stop spreadsheets from running it as a formula.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(repos) {
  const rows = [CSV_COLUMNS.map(([name]) => name).join(',')];
  for (const repo of repos) rows.push(CSV_COLUMNS.map(([, read]) => csvCell(read(repo))).join(','));
  return `${rows.join('\n')}\n`;
}
