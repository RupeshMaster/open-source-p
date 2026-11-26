// Minimal GitHub REST client for the search endpoints. Runs in both Node and the browser.

export class GitHubError extends Error {
  constructor(message, { status, body } = {}) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.body = body;
  }
}

export class RateLimitError extends GitHubError {
  constructor(message, { status, body, retryAfterMs } = {}) {
    super(message, { status, body });
    this.name = 'RateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

const SECONDARY_LIMIT_WAIT_MS = 60_000;

function isRateLimited(response, body) {
  if (response.status === 429) return true;
  if (response.status !== 403) return false;
  return (
    response.headers.get('x-ratelimit-remaining') === '0' ||
    response.headers.has('retry-after') ||
    /rate limit/i.test(body?.message ?? '')
  );
}

function retryDelayMs(response, now, attempt) {
  const retryAfter = Number(response.headers.get('retry-after'));
  if (retryAfter > 0) return retryAfter * 1000;
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  if (response.headers.get('x-ratelimit-remaining') === '0' && reset > 0) {
    // One extra second so the retry lands after the window has reset.
    return Math.max(reset * 1000 - now + 1000, 1000);
  }
  // A secondary (abuse) limit: quota is left and no reset time applies. GitHub asks for
  // at least a minute, longer on each repeat; retrying sooner extends the block.
  return SECONDARY_LIMIT_WAIT_MS * 2 ** attempt;
}

export class GitHubClient {
  /**
   * @param {object} [options]
   * @param {string} [options.token] personal access token; raises the search limit from 10 to 30 requests a minute
   * @param {boolean} [options.waitOnRateLimit] sleep and retry instead of throwing RateLimitError
   * @param {number} [options.maxWaitMs] longest single wait accepted when waitOnRateLimit is set
   * @param {number} [options.minIntervalMs] shortest gap between requests; bursts trip GitHub's secondary limit
   * @param {(waitMs: number) => void} [options.onWait]
   */
  constructor({
    token,
    baseUrl = 'https://api.github.com',
    userAgent,
    waitOnRateLimit = false,
    maxWaitMs = 5 * 60_000,
    maxRetries = 5,
    minIntervalMs = 0,
    onWait,
    fetch: fetchImpl = (...args) => globalThis.fetch(...args),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = () => Date.now(),
  } = {}) {
    this.token = token || null;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.userAgent = userAgent;
    this.waitOnRateLimit = waitOnRateLimit;
    this.maxWaitMs = maxWaitMs;
    this.maxRetries = maxRetries;
    this.minIntervalMs = minIntervalMs;
    this.lastRequestAt = -Infinity;
    this.onWait = onWait;
    this.fetch = fetchImpl;
    this.sleep = sleep;
    this.now = now;
    this.requestCount = 0;
    this.rateLimit = null;
  }

  async request(path, params = {}) {
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(params)) {
      if (value != null && value !== '') url.searchParams.set(key, String(value));
    }

    const headers = { Accept: 'application/vnd.github+json' };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (this.userAgent) headers['User-Agent'] = this.userAgent;

    for (let attempt = 0; ; attempt++) {
      const gap = this.lastRequestAt + this.minIntervalMs - this.now();
      if (gap > 0) await this.sleep(gap);
      this.lastRequestAt = this.now();

      this.requestCount++;
      const response = await this.fetch(url.toString(), { headers });
      const body = await response.json().catch(() => null);

      if (response.ok) {
        this.rateLimit = {
          limit: Number(response.headers.get('x-ratelimit-limit')) || null,
          remaining: Number(response.headers.get('x-ratelimit-remaining') ?? NaN),
          resetAt: Number(response.headers.get('x-ratelimit-reset')) * 1000 || null,
        };
        return body;
      }

      const detail = body?.message ?? response.statusText ?? 'request failed';
      if (isRateLimited(response, body)) {
        const retryAfterMs = retryDelayMs(response, this.now(), attempt);
        if (this.waitOnRateLimit && attempt < this.maxRetries && retryAfterMs <= this.maxWaitMs) {
          this.onWait?.(retryAfterMs);
          await this.sleep(retryAfterMs);
          continue;
        }
        throw new RateLimitError(`GitHub rate limit reached: ${detail}`, {
          status: response.status,
          body,
          retryAfterMs,
        });
      }

      const fieldErrors = (body?.errors ?? []).map((error) => error.message).filter(Boolean);
      const suffix = fieldErrors.length ? ` (${fieldErrors.join('; ')})` : '';
      throw new GitHubError(`GitHub API error ${response.status}: ${detail}${suffix}`, {
        status: response.status,
        body,
      });
    }
  }

  search(kind, query, { sort, order = 'desc', perPage = 30, page = 1 } = {}) {
    return this.request(`/search/${kind}`, {
      q: query,
      sort: sort && sort !== 'best-match' ? sort : undefined,
      order: sort && sort !== 'best-match' ? order : undefined,
      per_page: perPage,
      page,
    });
  }

  searchRepos(query, options) {
    return this.search('repositories', query, options);
  }

  searchIssues(query, options) {
    return this.search('issues', query, options);
  }
}
