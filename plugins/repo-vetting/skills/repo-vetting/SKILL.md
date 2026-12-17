---
name: repo-vetting
description: "Vet a GitHub-hosted repo, tool, plugin, or skill before installing, running, or copying code from it. Runs a key-free GitHub-metadata scan (downloads nothing, runs nothing) for scam and spam signals — off-GitHub download buttons, payload archives hidden inside the repo, bought stars, topic flooding, creation bursts, binaries without source, crack/bait phrases — then guides manual checks for licence traps, paid-API wrappers, and unsafe installs. Use when the user shares a GitHub repo, account, or topic link and asks whether it is safe, legit, a scam, worth installing, or usable commercially: \"is this repo safe?\", \"should I install X from GitHub?\", \"is this a scam?\", \"can we use this at work?\", هل هذا الريبو آمن، نثبّته؟، افحص هذه الأداة. Not for creating repos, reviewing PRs, or checking your own repo before publishing."
---

# repo-vetting — افحص الريبو قبل أن تثبّته

Most bad repos look fine on the page. The tells are in metadata the page does not show: how old the
owner's account is, where the download button really goes, whether there is any code behind the README.
This skill measures those facts first, then checks what a script cannot judge.

**Hard rule while vetting:** never download, open, or run a release asset, installer, or archive from a
repo you have not finished vetting. Read metadata only.

## Step 1 — run the scan

```bash
node scripts/repo_triage.mjs https://github.com/owner/repo
```

Run it from this skill's folder, or pass the full path to `scripts/repo_triage.mjs`. Needs Node 18+.

Other inputs:
- several repos at once: `node scripts/repo_triage.mjs owner/a owner/b owner/c` — this also enables the
  cross-account check (the same download link across 3+ fresh accounts)
- a GitHub topic page: pass the URL `https://github.com/topics/<name>` or `--topic <name>` — scans up
  to 30 repos under it with a token, the first 6 without one
- an account: `https://github.com/<login>` — checks for a creation burst
- `--json` for one JSON document on stdout (`{accounts, repos}`); `--selftest` to check the detectors offline

No API key is needed. Without one, GitHub allows 60 requests per hour and each repo costs 7–16, so
expect about 4–8 repos per hour. Setting `GITHUB_TOKEN` raises the limit; it is optional. If the
limit runs out mid-batch, the script still prints every repo it finished and lists the rest as
"not scanned". A repo marked "creation-burst NOT checked" is missing that check, so rerun it later.

The script prints facts and weighted flags. 🔴 ≥7 · 🟡 3–6 · 🟢 <3. **It never prints a verdict.**
🟢 means the checked signals did not appear — not that the repo is safe.

## Step 2 — read the flags

| Flag | Weight | What it means |
|---|---|---|
| `offsite-download` | 3 | A link whose own text says download/setup/installer leaves GitHub for an unknown host. Payloads hosted off GitHub escape its scanning. |
| `in-repo-archive` | 3 | The README pushes you to a zip/exe committed inside the repo: a badge whose image source is the archive, a "Releases" or "Issues" link that leads to it, or one file taking more than half of all README links. A repo that only contains an archive is not flagged. |
| `stars-bought` | 3 | 10+ stars, 0 forks, under 90 days old. |
| `creation-burst` | 3 | The owner created 5+ repos with identical content within 10 minutes — search-poisoning copies. |
| `cross-owner-campaign` | 3 | Batch mode: the same off-GitHub download link on 3+ different fresh accounts. |
| `owner-fresh` | 2 | Owner account under 150 days old. |
| `virustotal-prop` | 2 | A VirusTotal link in the README — usually offered as proof the download is clean. |
| `binary-over-source` | 2 | Release ships zip/rar/7z/exe/msi/dmg/apk while the repo is under 100KB. |
| `tiny-repo` | 2 | Under 60KB, and fewer bytes of code than characters of README — marketing without code. |
| `bait-phrase` | 2 | One flag listing every match: "free ChatGPT/Claude", "free API keys", a reverse proxy for a paid AI service, crack/keygen language, a password next to an archive, "disable your antivirus". |
| `commercial-terms` | 2 | The README mentions a commercial/enterprise licence. |
| `topic-flood` | 1 | 12+ topics. Many healthy projects do this too, so look at whether the topics are related. |
| `no-source`, `no-license`, `custom-license`, `agpl`, `needs-api-key`, `no-history`, `single-burst`, `repo-fresh`, `owner-solo`, `stars-ratio`, `binary-asset` | 1 | Weak alone; they matter in combination. |

One weak flag on an otherwise healthy repo is normal. Several strong flags together are the pattern.

## Step 3 — manual checks the scanner cannot do

Do these even when the scan is 🟢. Details and examples are in `references/patterns.md`.

1. **Read the licence text, not the badge.** Open `LICENSE` and any "Licensing" section of the README.
   AGPL plus a sentence like "commercial use requires a paid licence" means business use is not free.
   A custom licence (`custom-license`) is often free for individuals and paid for companies above a size.
   No licence at all means you may run it but have no right to copy its files — take the idea, not the code.
2. **Find the core feature.** Is the product the code in the repo, or a thin wrapper that sends your
   requests to a paid external API? Look for `*_API_KEY` env vars, a "Powered by" badge, and a pricing
   or "white label" link. A free MIT wrapper around a paid API is not a free tool.
3. **Confirm there is source code.** List the files without downloading anything:
   `curl -s https://api.github.com/repos/<owner>/<repo>/contents` (names and sizes only, no key), or
   open the file tree in the browser. A repo
   that is only a README, a "system requirements" list, and a folder with an archive is a delivery
   vehicle, not a project.
4. **Check the install method.** `curl … | bash` or a VSIX from a domain you do not recognise: read the
   script first. A tool that patches another tool's installed bundle, or updates itself without
   signatures, is a reject.
5. **Check overlap with what you already run.** A framework that replaces your existing agent setup,
   or a bundle of 100+ agents/skills, costs more than it gives. Take the one piece you need.
6. **Do not trust topic pages.** A GitHub topic page is a search result, not a curated list. Vet every
   repo on it individually.

## Step 4 — report

Report in this order, short:

1. **Facts** — the scan's numbers that matter (owner age, stars/forks, licence, where downloads go).
2. **Flags** — strong ones first, each with its number.
3. **Manual checks** — what you checked in step 3 and what you found.
4. **Verdict** — one of:
   - **Adopt** — no strong flags, licence fits the intended use, core feature is local.
   - **Take the idea only** — useful method, but licence, cost, or overlap rules out installing it.
   - **Reject** — paid key required for the core feature, licence does not fit, or unsafe install.
   - **Likely scam** — off-GitHub download + no source, `in-repo-archive` with a mislabeled link, or a creation burst / cross-account campaign.
     Say this plainly and tell the user not to download anything from it.

Never say a repo is "safe". Say which signals you checked and that none appeared.
