# TokenMeter — See where your AI API money actually goes

**Your AI bill is a mystery until it is not.** TokenMeter is a free,
open-source, browser-only cost lens for AI API usage. Drop in an OpenAI or
Anthropic usage export and get cost by model, day and project, plus the
waste your provider dashboard never flags: retry storms, oversized
contexts, and premium models doing small jobs.

No signup. No server. No build step. Your usage data never leaves your
machine.

![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)
![Runs in the browser](https://img.shields.io/badge/runs-100%25%20in%20browser-blue)
![No build step](https://img.shields.io/badge/build-none-orange)

## Why TokenMeter?

Provider dashboards lag, hide per-project attribution, and never tell you
*why* the bill jumped. The pain is well documented and current:

- A developer woke up to a **$6,000 overnight burn** from a single
  unattended agent loop on Claude Opus; the Anthropic dashboard lagged by
  days and the spike was invisible until the limit email landed
  (r/ClaudeAI, May 2026, 1,175 upvotes).
- A 39-run failure loop burned a weekly Claude Code allowance in 3.83
  days plus $45.61 overage; the designed load explained only a quarter of
  the spend, retries and failures explained the rest
  (anthropics/claude-code issue #110395, Nov 2026).
- A founder lost **$101.45 in automatic credit purchases** after Claude
  Code ran 14 rounds of Opus test-writing without ever estimating the
  cost (Medium, Nov 2026).
- Requesty's 30 days of production data (330+ points on Hacker News,
  Dec 2026): **23.1% of the Claude bill** went to rebuilding prompt caches
  after breaks longer than five minutes.
- Claude Pro's $20 plan now ships a non-rollover $20 programmatic credit;
  the moment it is exhausted, usage bills at API rates with no friction
  warning (Dev.to, Nov 2026).

TokenMeter exists so you see the spike, the loop, and the wrong model
*before* the bill arrives, from the export you already have.

## Quick start

```bash
git clone https://github.com/muhammadhaim0786/tokenmeter.git
cd tokenmeter
open index.html        # or double-click the file
```

Then drop in an export, or press **Load demo data** to see the full report
in ten seconds. The demo is a 14-day, 3-project dataset costing $24.54
that triggers five waste flags worth about $44.39 in potential saving,
including a 132-request retry storm and a premium model summarizing Slack
messages.

## Where to get an export

- **OpenAI:** platform.openai.com → Settings → Usage → export, or the
  Usage API grouped by model and project.
- **Anthropic:** console.anthropic.com → Usage → Export CSV (breaks down
  by API key and model).
- **Gemini / others:** any CSV or JSON with columns for model, date,
  input tokens, output tokens, and optionally project, API key, and cache
  tokens.
- **JSONL logs:** one usage object per line also works.

TokenMeter reads `model`, `timestamp`/`date`, `input_tokens`/
`prompt_tokens`, `output_tokens`/`completion_tokens`, `project`,
`cost_usd` when present, and cache token columns when present. If your
export already carries a `cost_usd` column, that provider-reported cost
is used as-is; otherwise TokenMeter prices tokens from the editable
price table.

## What it shows

- **Totals:** spend, tokens, requests, average per day, and a 30-day
  projection, with an optional monthly budget bar.
- **Spend by day:** bar chart, with days costing more than 2.5x the
  median day highlighted in red.
- **Spend by model and by project:** sortable tables with token and
  request counts.
- **Waste flags, each with a dollar estimate:**
  - **Retry storm:** 50+ requests for one model and project in a day
    averaging under 200 output tokens (a failure loop).
  - **Oversized context:** a model and project averaging over 50k input
    tokens per request.
  - **Wrong model for the job:** a premium model (output $15+/1M)
    averaging under 400 output tokens.
  - **Zero cache hits:** no cache reads across 20+ requests and 1M+
    input tokens.
  - **Cost spike:** a day costing 2.5x the median day and over $5.
  - **Output-heavy bill:** output tokens over 60% of a priced bill
    above $5.
  - **Unpriced models:** models missing from the price table, whose
    spend shows as $0.
- **Shareable report:** a Markdown summary (totals, breakdowns, flags)
  to copy, download, or paste into a PR, plus a per-row cost CSV.

## Price table

Rates are editable defaults per 1M tokens in USD, as of Dec 2026
(GPT-5, GPT-4o, Claude Opus/Sonnet/Haiku, Gemini 2.5 Pro/Flash,
DeepSeek, Grok, Llama, Mistral, Qwen). Edit any rate and the whole
report reprices instantly. Cache reads are billed at 10% of the input
rate for Anthropic models and 50% for OpenAI models; cache writes at
125%. Verify rates against your provider pricing page before quoting
the numbers.

## Privacy

TokenMeter runs entirely in your browser. Files are parsed locally with
`FileReader`; nothing is uploaded, stored on a server, or sent anywhere.
There is no analytics and no tracking.

## Files

| File | What it is |
|---|---|
| `index.html` | The app shell |
| `style.css` | All styling |
| `app.js` | UI: intake, charts, tables, report export |
| `core.js` | Pure logic: parsing, pricing, aggregation, waste detection (unit tested, no DOM) |
| `sample-data.csv` | Demo dataset (14 days, 3 projects) |
| `smoke-test.js` | Node smoke test: `node smoke-test.js` |
| `tools/dom-smoke-test.js` | DOM smoke test (demo flow, budget, failure path): `node tools/dom-smoke-test.js` |
| `tools/make-sample-csv.js` | Regenerates `sample-data.csv` from the demo generator |

## Smoke test

```bash
node smoke-test.js
```

27 checks, all passing as of 2026-12-04: hand-computed pricing for
GPT-4o mini ($0.75 for 1M in / 1M out) and Claude Sonnet with cache
tokens ($2.2575), JSONL parsing, provider-reported cost passthrough,
all four demo waste flags firing, a clean dataset raising no flags,
and failure cases (garbage input, empty input, broken JSON, unknown
model) handled without crashing.

## Roadmap

- OpenAI Usage API / Anthropic Usage API live pull (with a key the user
  pastes, calls straight from the browser)
- Budget alerts: warn when projected spend crosses the monthly budget
- Week-over-week comparison: load two exports and diff them
- Cost per feature: tag rows by feature and rank them

Ideas and pull requests are welcome.

## Contributing

Found a pricing error or a waste pattern TokenMeter misses? Open an
issue or send a PR. Keep it dependency-free: `index.html` plus a few
files is the whole install.

## License

MIT © Muhammad Haim
