<p align="center">
  <img src="public/icon.svg" width="76" height="76" alt="Web3 Radar icon" />
</p>

<h1 align="center">Web3 Radar</h1>

<p align="center">
  <strong>Real-time Web3 airdrop radar, personal tracker, and live market intel.</strong><br />
  Free, keyless, 100% English, and open source — no sign-in or wallet connect required.
</p>

<p align="center">
  <a href="https://katsugtgz.github.io/web3-data-dashboard/"><strong>Launch Live App →</strong></a>
  &nbsp;·&nbsp;
  <a href="#showcase">Feature Showcase</a>
  &nbsp;·&nbsp;
  <a href="#what-you-get">Highlights</a>
  &nbsp;·&nbsp;
  <a href="#agent-cli">Agent CLI</a>
  &nbsp;·&nbsp;
  <a href="#self-host">Self-Host</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/hero-brand.png" />
    <source type="image/webp" srcset="docs/readme/hero-brand.webp" />
    <img src="docs/readme/hero-brand.gif" width="100%" alt="Web3 Radar across Desktop, Web Tablet, and Mobile in dark mode" />
  </picture>
</p>

<p align="center">
  <sub>Multi-device brand preview (Desktop · Web · Mobile) — <a href="docs/readme/brand-motion.mp4">Watch full 1080p MP4</a></sub>
</p>

---

### Status & Releases

<table width="100%">
<tr>
<td width="25%" valign="top">
<strong>CI &amp; Quality</strong><br /><br />
<a href="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/ci.yml"><img src="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/ci.yml/badge.svg?branch=master" alt="CI" /></a><br />
<a href="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/react-doctor.yml"><img src="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/react-doctor.yml/badge.svg?branch=master" alt="React Doctor" /></a><br />
<a href="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/lighthouse.yml"><img src="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/lighthouse.yml/badge.svg?branch=master" alt="Lighthouse CI" /></a><br />
<sub>Automated tests, audits &amp; safety gates</sub>
</td>
<td width="25%" valign="top">
<strong>CLI Release</strong><br /><br />
<a href="https://github.com/katsugtgz/web3-data-dashboard/releases"><img src="https://img.shields.io/github/v/tag/katsugtgz/web3-data-dashboard?filter=radar-cli-v*&amp;label=radar-cli&amp;style=flat-square&amp;color=0171E3&amp;labelColor=15171B" alt="Radar CLI Release" /></a><br />
<a href="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/radar-cli.yml"><img src="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/radar-cli.yml/badge.svg" alt="Radar CLI Build" /></a><br />
<sub>Standalone macOS &amp; Linux binaries · <a href="public/agent/cli.md">Guide</a></sub>
</td>
<td width="25%" valign="top">
<strong>Live Deployment</strong><br /><br />
<a href="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/pages.yml"><img src="https://github.com/katsugtgz/web3-data-dashboard/actions/workflows/pages.yml/badge.svg?branch=master" alt="Deploy to GitHub Pages" /></a><br />
<a href="https://katsugtgz.github.io/web3-data-dashboard/"><img src="https://img.shields.io/badge/Web%20App-Live-34D399?style=flat-square&amp;labelColor=15171B" alt="Live Web App" /></a><br />
<sub>Instant browser app · <a href="https://katsugtgz.github.io/web3-data-dashboard/">Open site →</a></sub>
</td>
<td width="25%" valign="top">
<strong>Zero-Cost &amp; Local</strong><br /><br />
<img src="https://img.shields.io/badge/Infra-%240%20Keyless-0171E3?style=flat-square&amp;labelColor=15171B" alt="$0 Keyless Infrastructure" /><br />
<img src="https://img.shields.io/badge/Feed-100%25%20English-1A1C21?style=flat-square&amp;labelColor=15171B" alt="100% English Feed" /><br />
<sub>No API keys · No wallet connect · Dark &amp; Light</sub>
</td>
</tr>
</table>

---

<a id="showcase"></a>

## Feature Showcase

Every core workflow across four concise tours — live drops, curated airdrops, personal tracking, and real-time markets.

<table width="100%">
<tr>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/feature-1-drops.png" />
  <img src="docs/readme/feature-1-drops.gif" width="480" alt="Live Drops feed with multi-source corroboration, Compact table view, and Agent Brief preview" />
</picture><br />
<strong>1. Live Drops &amp; Safety Signals</strong><br />
Filter real-time drops by corroborated sources (<code>2+</code>), switch between Card and Compact table views, inspect risk flags, and preview or copy <strong>research notes</strong> for unreviewed items or an <strong>agent brief</strong> for a verified playbook.
</td>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/feature-2-airdrops.png" />
  <img src="docs/readme/feature-2-airdrops.gif" width="480" alt="Curated Airdrop Radar with $0 Free filter, Upcoming TGE carousel, and task checklist drawer" />
</picture><br />
<strong>2. Curated Airdrops &amp; TGE Rail</strong><br />
Browse ranked pre-token opportunities, narrow down <code>$0 Free</code> paths, scan the upcoming TGE countdown carousel, and check off interactive project tasks.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/feature-3-tracker.png" />
  <img src="docs/readme/feature-3-tracker.gif" width="480" alt="Personal Tracker with expandable checklists and multi-format Export modal" />
</picture><br />
<strong>3. Personal Tracker &amp; Exports</strong><br />
Track projects privately in your browser with statuses, priorities, wallet tags, and checklists — then export cleanly to <strong>Excel / Sheets</strong>, <strong>CSV</strong>, <strong>Notion</strong>, <strong>Obsidian</strong>, or a JSON backup.
</td>
<td width="50%" valign="top">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/feature-4-markets.png" />
  <img src="docs/readme/feature-4-markets.gif" width="480" alt="Live Markets across Crypto, DeFi, Yields, Trending, GitHub, Meta directory, and Agent Profile" />
</picture><br />
<strong>4. Live Markets, Meta &amp; Agent Profile</strong><br />
Sweep keyless <strong>Crypto</strong>, <strong>DeFi TVL</strong>, <strong>Yields</strong>, <strong>Trending</strong>, and <strong>GitHub Radar</strong> tables, browse the <strong>Meta</strong> AI-bounty directory, and configure local guardrails in <strong>Agent Profile</strong>.
</td>
</tr>
</table>

---

<a id="what-you-get"></a>

## What You Get

- **Signal over noise** — Deduplicates public announcements across channels and feeds into scored, English-only cards with domain safety checks.
- **One place to track** — Save any drop or curated project to a local-only **Tracker** with progress bars, wallet labels, custom tasks, and one-click exports.
- **Built for humans & AI agents** — Generate safe Markdown **Agent Briefs** with explicit human-approval checkpoints for logins, CAPTCHAs, or wallet signing.
- **Live keyless markets** — Track top coins, DeFi TVL, yields, trending tokens, and active Web3 repos without accounts or API keys.
- **Responsive everywhere** — Adapts cleanly from desktop sidebar to tablet and mobile views, with instant Dark & Light themes.

---

<a id="agent-cli"></a>

## Read-Only Agent CLI

Query the live public catalog or inspect source evidence from the terminal without signing in or connecting a wallet.

```bash
radar context --json
radar airdrops list --limit 10 --offset 0 --json
radar airdrops show '<id>' --json
radar browse '<source_url>' --json
```

Start at the [agent discovery index](https://katsugtgz.github.io/web3-data-dashboard/llms.txt), read the [CLI guide](public/agent/cli.md), or download standalone binaries (`radar-darwin-arm64`, `radar-linux-x64`) from [GitHub Releases](https://github.com/katsugtgz/web3-data-dashboard/releases). From a local checkout, run `bun cli/radar.ts context --json`.

---

<a id="self-host"></a>

## Self-Host & Contributing

<details>
<summary><strong>Quick local setup</strong> (click to expand)</summary>

```bash
bun install --frozen-lockfile
bun dev
```

This starts the app against the committed public snapshots — no API keys required.

</details>

For Worker API setup, ingestion schedules, verification commands, and Cloudflare + GitHub Pages deployment, see **[docs/architecture.md](docs/architecture.md)**.

---

<sub>Reviewed first-party project marks, when available, are documented in <a href="docs/project-marks.md">project mark provenance</a>. Web3 Radar is an independent aggregator; project marks are identifiers, not endorsements.</sub>
