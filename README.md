# Open Source Finder

Find open-source projects on GitHub, and issues in them you can work on.

It comes as a command-line tool (`osp`) and a web page. Both search GitHub live, so results are always current, and neither needs an account, a server or any dependencies beyond Node.js.

- **Search projects** by keyword, language, topic, license, stars and recent activity.
- **Find work to do**: filter to projects with open "good first issue" or "help wanted" issues, and list those issues for one project or across all of GitHub.
- **Collect in bulk**: save thousands of matching projects to JSON or CSV, past the 1000-result limit of a normal GitHub search.

Only projects with a license GitHub can detect are shown by default, since a public repo without a license is not open source.

## Getting started

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/RupeshMaster/open-source-p.git
cd open-source-p
npm link        # optional: makes the `osp` command available everywhere
```

Without `npm link`, run `node bin/osp.js` wherever the examples say `osp`.

## Web page

```sh
osp web
```

Then open <http://localhost:4173>. Fill in the filters and press **Search**; on any project, **Issues to work on** lists its open, unassigned beginner-friendly issues. The address bar updates with your filters, so a search can be bookmarked or shared.

The page is plain HTML, CSS and JavaScript with no build step. It also works on GitHub Pages: in the repository settings, set Pages to deploy from the `main` branch, root folder.

## Command line

```sh
# Rust projects with at least 500 stars that have good first issues
osp search --language rust --good-first-issues --min-stars 500

# Keyword search, limited to projects pushed to in the last 30 days
osp search "static site generator" --pushed-within 30

# Beginner-friendly open issues in Go projects, newest activity first
osp issues --language go

# The same, for one project
osp issues vercel/next.js

# Save the 5000 most-starred machine-learning projects to a spreadsheet
osp collect --topic machine-learning --min-stars 1000 --max 5000 --out ml.csv
```

Run `osp --help` for every option. `search` and `issues` print JSON with `--json`, and `search` prints CSV with `--csv`.

### Project filters

| Option | Meaning |
| --- | --- |
| `-l, --language <name>` | Main language, e.g. `python`, `"jupyter notebook"` |
| `-t, --topic <topic>` | Topic; repeat to require several |
| `--license <key>` | Exact license, e.g. `mit`, `apache-2.0`, `gpl-3.0` |
| `--min-stars <n>`, `--max-stars <n>` | Star range |
| `--pushed-within <days>` | Had a push in the last N days |
| `--good-first-issues` | Has open "good first issue" issues |
| `--help-wanted` | Has open "help wanted" issues |
| `--any-license` | Also include repos with no detected license |
| `--include-forks`, `--include-archived` | Also include forks / archived repos |

## Limits worth knowing

- **Rate limits.** GitHub allows 10 searches a minute without a token and 30 with one. Set `GITHUB_TOKEN` (or `GH_TOKEN`) for the CLI, or paste a token into the web page. A [fine-grained token](https://github.com/settings/personal-access-tokens/new) with no extra permissions is enough. `osp collect` waits out the limit by itself.
- **"All" of GitHub.** GitHub hosts hundreds of millions of public repositories and returns at most 1000 results per search. `osp collect` gets past that by splitting a search into star ranges (and creation-date ranges) that each fit under the limit. That makes large collections possible, but each one is still a filtered slice: add `--min-stars`, `--language` or `--topic` to keep it to a size worth having. Without a token, expect at most about 1000 projects a minute.
- **Licenses.** License detection is GitHub's. A project whose license file GitHub cannot classify is still shown; a project with no license file is hidden unless you pass `--any-license`.

## Development

```sh
npm test
```

The tests use Node's built-in test runner and never call GitHub.

| Path | What it is |
| --- | --- |
| `src/query.js` | Turns filters into GitHub search queries |
| `src/github.js` | Small GitHub API client with rate-limit handling |
| `src/search.js` | Project and issue search |
| `src/collect.js` | Bulk collection past the 1000-result limit |
| `src/format.js` | Terminal and CSV output |
| `src/cli.js`, `bin/osp.js` | The `osp` command |
| `src/server.js` | Local server behind `osp web` |
| `index.html`, `web/` | The web page |

`src/query.js`, `github.js`, `search.js`, `collect.js` and `format.js` run unchanged in Node and in the browser.

## License

[MIT](LICENSE)
