// Builds GitHub search query strings. Runs in both Node and the browser.

const DAY_MS = 24 * 60 * 60 * 1000;

function quote(value) {
  const text = String(value).replaceAll('"', '').trim();
  return /\s/.test(text) ? `"${text}"` : text;
}

export function toDateString(date) {
  return date.toISOString().slice(0, 10);
}

export function daysAgo(days, now = new Date()) {
  return toDateString(new Date(now.getTime() - days * DAY_MS));
}

export function rangeQualifier(min, max) {
  const hasMin = min != null;
  const hasMax = max != null;
  if (hasMin && hasMax) return min === max ? `${min}` : `${min}..${max}`;
  if (hasMin) return `>=${min}`;
  if (hasMax) return `<=${max}`;
  return null;
}

export function normalizeTopic(topic) {
  return String(topic).trim().toLowerCase().replace(/\s+/g, '-');
}

function toList(value) {
  if (value == null) return [];
  const items = Array.isArray(value) ? value : String(value).split(',');
  return items.map((item) => String(item).trim()).filter(Boolean);
}

/**
 * @param {object} opts
 * @param {string} [opts.keywords] free text matched against name, description and README
 * @param {string} [opts.language]
 * @param {string|string[]} [opts.topics]
 * @param {string} [opts.license] SPDX-style key such as "mit" or "apache-2.0"
 * @param {number} [opts.minStars]
 * @param {number} [opts.maxStars]
 * @param {number} [opts.pushedWithinDays] only repos with a push in the last N days
 * @param {{from: string, to: string}} [opts.created] creation date range, YYYY-MM-DD
 * @param {boolean} [opts.goodFirstIssues] only repos with open "good first issue" issues
 * @param {boolean} [opts.helpWanted] only repos with open "help wanted" issues
 * @param {boolean} [opts.includeForks]
 * @param {boolean} [opts.includeArchived]
 */
export function buildRepoQuery(opts = {}, now = new Date()) {
  const parts = [];
  const keywords = (opts.keywords ?? '').trim();
  if (keywords) parts.push(keywords);

  if (opts.language) parts.push(`language:${quote(opts.language)}`);
  for (const topic of toList(opts.topics)) parts.push(`topic:${normalizeTopic(topic)}`);
  if (opts.license) parts.push(`license:${String(opts.license).trim().toLowerCase()}`);

  const hasStarBound = opts.minStars > 0 || opts.maxStars != null;
  if (hasStarBound) parts.push(`stars:${rangeQualifier(opts.minStars, opts.maxStars)}`);

  if (opts.pushedWithinDays > 0) parts.push(`pushed:>=${daysAgo(opts.pushedWithinDays, now)}`);
  if (opts.created) parts.push(`created:${opts.created.from}..${opts.created.to}`);
  if (opts.goodFirstIssues) parts.push('good-first-issues:>0');
  if (opts.helpWanted) parts.push('help-wanted-issues:>0');
  if (opts.includeForks) parts.push('fork:true');
  if (!opts.includeArchived) parts.push('archived:false');
  parts.push('is:public');

  return parts.join(' ');
}

/**
 * @param {object} opts
 * @param {string} [opts.repo] "owner/name"; omit to search across GitHub
 * @param {string} [opts.keywords]
 * @param {string} [opts.language] language of the repository the issue is in
 * @param {string|string[]} [opts.labels] an issue matches if it has any of these
 * @param {boolean} [opts.includeAssigned] include issues someone is already assigned to
 * @param {number} [opts.updatedWithinDays]
 */
export function buildIssueQuery(opts = {}, now = new Date()) {
  const parts = [];
  const keywords = (opts.keywords ?? '').trim();
  if (keywords) parts.push(keywords);

  if (opts.repo) parts.push(`repo:${opts.repo}`);
  parts.push('is:issue', 'is:open');

  const labels = toList(opts.labels);
  if (labels.length) parts.push(`label:${labels.map((label) => `"${label.replaceAll('"', '')}"`).join(',')}`);
  if (!opts.includeAssigned) parts.push('no:assignee');
  if (opts.language) parts.push(`language:${quote(opts.language)}`);
  if (opts.updatedWithinDays > 0) parts.push(`updated:>=${daysAgo(opts.updatedWithinDays, now)}`);
  if (!opts.repo) parts.push('archived:false');

  return parts.join(' ');
}
