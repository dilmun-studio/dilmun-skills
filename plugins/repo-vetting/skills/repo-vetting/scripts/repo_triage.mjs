#!/usr/bin/env node
// repo_triage — mechanical red flags for any GitHub repo, read BEFORE you install or copy from it.
//
// Principle: the script never issues a verdict and never guesses intent. It measures checkable
// facts (dates, ratios, link hosts, licence ids) and prints each flag next to the number that
// produced it. A flag without a number is confident nonsense. The verdict stays with you.
//
// Safety — what the script never does:
//   · never downloads a release asset (zip/exe/…)   · never contacts any host except api.github.com
//   · never runs anything from the repo. README links are parsed as text and counted by host only.
//
// Usage:
//   node repo_triage.mjs <url|owner/repo|github.com/user> [...]
//   node repo_triage.mjs --topic <topic-name>
//   node repo_triage.mjs --selftest            (offline, checks the detectors)
//   add --json for machine-readable output.
//
// Rate limit: unauthenticated = 60 requests/hour, and one repo costs 7–16 requests (about 4–8 repos).
// If GITHUB_TOKEN is set it is used to raise the limit — optional; the script works without it, caps
// --topic at 6 repos, and still prints what it scanned if the limit runs out mid-batch.
//
// Requires Node 18+ (global fetch).

const API = "https://api.github.com";
const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const args = argv.filter((a) => a !== "--json");

const headers = {
  Accept: "application/vnd.github+json",
  "User-Agent": "repo-vetting-triage",
  ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
};

const DAY = 86_400_000;
const daysSince = (iso) => Math.round((Date.now() - new Date(iso).getTime()) / DAY);
const daysBetween = (a, b) => Math.round(Math.abs(new Date(a) - new Date(b)) / DAY);

async function gh(path, raw = false) {
  const res = await fetch(`${API}${path}`, {
    headers: raw ? { ...headers, Accept: "application/vnd.github.raw" } : headers,
  });
  if (res.status === 403 || res.status === 429) {
    const reset = res.headers.get("x-ratelimit-reset");
    throw new Error(
      `GitHub rate limit hit (${res.status})` +
        (reset ? ` — resets at ${new Date(reset * 1000).toLocaleTimeString()}` : "") +
        " — set GITHUB_TOKEN to raise it"
    );
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub ${res.status} on ${path}`);
  return raw ? res.text() : res.json();
}

// Item count via the Link header (cheaper than fetching the whole list)
async function countVia(path) {
  const res = await fetch(`${API}${path}${path.includes("?") ? "&" : "?"}per_page=1`, { headers });
  if (!res.ok) return null;
  const link = res.headers.get("link");
  if (link) {
    const m = link.match(/[?&]page=(\d+)>; rel="last"/);
    if (m) return Number(m[1]);
  }
  const body = await res.json().catch(() => []);
  return Array.isArray(body) ? body.length : null;
}

// GitHub logins hold only letters, digits and hyphens — so "github.com/user" (no scheme) is not
// read as owner "github.com". First path segments that are site pages, not owners, are refused.
const NOT_OWNER = /^(?:topics|orgs|search|collections|marketplace|settings|features|explore|sponsors|users)$/i;
const parseRef = (s) => {
  const m = String(s).match(/github\.com\/([A-Za-z0-9-]+)\/([^/\s?#]+)/i) || String(s).match(/^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/);
  return m && !NOT_OWNER.test(m[1]) ? `${m[1]}/${m[2].replace(/\.git$/, "")}` : null;
};
const topicOf = (s) => String(s).match(/github\.com\/topics\/([^/\s?#]+)/i)?.[1] ?? null;
const RATE = /rate limit/i;

// Bait phrases — taken from repos that were actually rejected, not guessed
const BAIT = [
  [/free\s+(?:alternative\s+to\s+)?(?:chatgpt|claude|copilot|cursor|midjourney)/i, "promises a free version of a paid service"],
  [/free\s+api\s*key|free[- ]apis?\b/i, "\"free API keys\""],
  // Only next to a paid AI service: a plain "reverse proxy" is normal networking (nginx in front of a server).
  [/reverse\s+prox(?:y|ies)[^.\n]{0,60}(?:openai|chatgpt|gpt-?[45]|claude|anthropic|copilot|gemini|midjourney)|(?:openai|chatgpt|gpt-?[45]|claude|anthropic|copilot|gemini|midjourney)[^.\n]{0,60}reverse\s+prox(?:y|ies)/i, "\"reverse proxy\" for a paid AI service"],
  [/\b(?:crack(?:ed)?|keygen|activat(?:or|ion\s+key)|licen[cs]e\s+key\s+free|nulled|pre[- ]activated)\b/i, "crack / activation language"],
  // A password counts only next to an archive word on the same line: config docs are full of
  // POSTGRES_PASSWORD=postgres and "password: changeme". (?<![a-z]) keeps "bypass:" out.
  [/(?:zip|rar|7z|archive|extract|unzip)[^\n]{0,60}(?<![a-z])pass(?:word)?[ \t]*[:=]|(?<![a-z])pass(?:word)?[ \t]*[:=][^\n]{0,60}(?:zip|rar|7z|archive|extract|unzip)|archive\s+password|winrar\s+password/i, "password-protected archive — dodges scanners"],
  [/disable\s+(?:your\s+)?(?:antivirus|windows\s+defender|smartscreen)/i, "asks you to disable protection"],
];

// Licence terms that turn "open source" into "pay for business use"
const COMMERCIAL = /(?:commercial|enterprise|company)\s+licen[cs]e|licen[cs]e\s+for\s+commercial\s+use|for\s+commercial\s+use[^.\n]{0,80}(?:contact|purchase|buy|paid|subscription)/i;

// Env vars that name an API key in the README — a thin client for a paid service usually has one
const API_KEY_VAR = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:API_KEY|APIKEY|TOKEN|SECRET_KEY)\b/g;

// "download" singular = a call to action. "downloads" plural = a stats badge (npm downloads) — excluded.
// \b does not work: spam badges write `Download_App_Name`, and `_` is a word character, so there is
// no boundary after "download". The boundary here is "not a Latin letter".
const DL_WORDS = /(?<![a-z])download(?![a-z])|installer|(?<![a-z])setup(?![a-z])|get\s+it\s+now|تنزيل|تحميل/i;
// Known infrastructure: badges, package registries, stats, CI, model hosts — not suspicious targets
const INFRA = /(^|\.)(?:npmjs\.(?:com|org)|npmcharts\.com|bundlephobia\.com|packagephobia\.com|jsdelivr\.net|unpkg\.com|pypi\.org|files\.pythonhosted\.org|download\.pytorch\.org|anaconda\.org|crates\.io|huggingface\.co|modelscope\.cn|ffmpeg\.org|hub\.docker\.com|youtube\.com|youtu\.be|codecov\.io|coveralls\.io|circleci\.com|travis-ci\.(?:org|com)|sonarcloud\.io|snyk\.io|gitpod\.io|codespaces\.new)$/;
const GITHUB = /(^|\.)github\.com$|githubusercontent\.com$/;
const BADGE = /(^|\.)shields\.io$|(^|\.)badgen\.net$|(^|\.)forthebadge\.com$|(^|\.)icons8\.com$/;

const hostOf = (u) => { try { return new URL(u).host.toLowerCase(); } catch { return null; } };

// Every README link as [text, target], absolute and relative
function linkPairs(readme) {
  const pairs = [];
  // Markdown [text](url), including one level of nested image [![alt](img)](url)
  for (const m of readme.matchAll(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^)\s>]+)/g))
    pairs.push([m[1], m[2]]);
  // HTML <a href="url"> … </a>
  for (const m of readme.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi))
    pairs.push([m[2], m[1]]);
  return pairs;
}

// Off-GitHub download targets in the README.
// The scope is the link's own anchor text, not the line it sits on. Taking every link on a line
// that mentions "download" flagged 6 of 10 legitimate repos (a docs link next to "download the
// release", a donate badge next to a #download link). The download word must be inside what you click.
// VirusTotal is excluded here — it is a "clean scan" claim, not a target; it has its own flag.
export const offsiteDownloadHosts = (readme) => [...new Set(offsiteDownloadLinks(readme).map(hostOf))];

export function offsiteDownloadLinks(readme) {
  return [...new Set(
    linkPairs(readme).filter(([, url]) => /^https?:\/\//.test(url))
      // The checked text includes the image alt and URL, because spam badges carry the label
      // inside the badge URL itself (`shields.io/badge/Download_App_1.1-Blue`).
      .filter(([anchor]) => DL_WORDS.test(anchor))
      .map(([, url]) => url.replace(/[/#]+$/, ""))
      .filter((u) => { const h = hostOf(u); return h && !GITHUB.test(h) && !BADGE.test(h) && !INFRA.test(h) && !/(^|\.)virustotal\.com$/.test(h); })
  )];
}

// Payload stored inside the repo: a zip committed as an ordinary file (`/raw/refs/heads/main/….zip`)
// is neither a release asset nor an off-GitHub link, so no other flag sees it. The file alone is NOT a
// signal — plenty of genuine projects commit datasets, templates or drivers. What separates the two is
// how the README points at it; any one of these is enough:
//   image-src  — a badge's image source is itself the archive (a bulk replace of every link in a copied README)
//   mislabeled — the link text says "releases" or "issues" but the target is an archive
//   dominant   — one file, linked at least twice, takes more than half of all README links
// Measured on 489 READMEs: 0 of 120 popular repos flagged; 43 of 232 repos not used in the design, all
// with the same look (copied project, random folder, names like Software-v3.6.zip).
const ARCHIVE_EXT = /\.(?:zip|rar|7z|exe|msi|dmg|apk)(?:[?#].*)?$/i;
const isInRepoArchive = (u) => ARCHIVE_EXT.test(u) && (
  /^https?:\/\//i.test(u)
    ? /^https?:\/\/(?:github\.com\/[^/]+\/[^/]+\/(?:raw|blob)|raw\.githubusercontent\.com)\//i.test(u)
    : !/^[a-z][a-z0-9+.-]*:|^\/\/|(?:^|\/)releases\//i.test(u));
export function inRepoArchive(readme) {
  const pairs = linkPairs(readme);
  const hits = pairs.filter(([, u]) => isInRepoArchive(u));
  const images = [...readme.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1] ?? m[2]);
  const img = images.find(isInRepoArchive);
  if (img) return { why: "image-src", url: img };
  // Image URLs and HTML tags are stripped first, so only words a reader sees count as the label
  const label = (a) => a.replace(/\(\s*https?:[^)]*\)|<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const lie = hits.find(([a]) => /\breleases\b|github\s+(?:release|issues)/i.test(label(a)));
  if (lie) return { why: "mislabeled", url: lie[1], label: label(lie[0]).slice(0, 40) };
  const byUrl = new Map();
  for (const [, u] of hits) byUrl.set(u, (byUrl.get(u) || 0) + 1);
  for (const [url, count] of byUrl)
    if (count >= 2 && count / pairs.length > 0.5) return { why: "dominant", url, count, total: pairs.length };
  return null;
}

// Cross-account campaign: several cracked-software repos under different fresh accounts, each README
// reworded so a README fingerprint misses them. The one constant is the download link itself — a
// gang can change text and accounts cheaply, but not where the payload lives. Batch mode only
// (--topic or several repos). Only accounts younger than CAMPAIGN_FRESH_DAYS count, because
// legitimate old accounts often share a vendor's official download page.
// items: [{ ref, owner, ownerAgeDays, urls }] ⇒ Map(ref → { url, owners[] })
export const CAMPAIGN_MIN_OWNERS = 3, CAMPAIGN_FRESH_DAYS = 150;
export function crossOwnerCampaigns(items, minOwners = CAMPAIGN_MIN_OWNERS, freshDays = CAMPAIGN_FRESH_DAYS) {
  const byUrl = new Map();
  for (const it of items) {
    if (it.ownerAgeDays == null || it.ownerAgeDays >= freshDays) continue;
    for (const u of it.urls || []) byUrl.set(u, [...(byUrl.get(u) || []), it]);
  }
  const hits = new Map();
  for (const [url, group] of byUrl) {
    const owners = [...new Set(group.map((g) => g.owner.toLowerCase()))];
    if (owners.length < minOwners) continue;
    for (const g of group) if (!hits.has(g.ref) || hits.get(g.ref).owners.length < owners.length) hits.set(g.ref, { url, owners });
  }
  return hits;
}

// Creation burst: one account created a dozen repos with the same README and keyword-stuffed names
// within minutes. Each copy looks normal alone; the pattern only shows at account level. Both
// conditions are required: time alone also catches a real org that migrated its repos at once,
// but those repos have different content.
// repos: [{ name, created_at, sig | sigs }] — sig = README or description fingerprint; null = no evidence.
export const BURST_WINDOW_MIN = 10, BURST_MIN = 5;
export function creationBurst(repos, windowMin = BURST_WINDOW_MIN, min = BURST_MIN) {
  const bySig = new Map();
  for (const r of repos) for (const sg of r.sigs || [r.sig]) if (sg) bySig.set(sg, [...(bySig.get(sg) || []), r]);
  let best = null;
  for (const group of bySig.values()) {
    const g = [...group].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    for (let i = 0, j = 0; j < g.length; j++) {
      while (new Date(g[j].created_at) - new Date(g[i].created_at) > windowMin * 60_000) i++;
      const n = j - i + 1;
      if (n >= min && (!best || n > best.count))
        best = { count: n, names: g.slice(i, j + 1).map((r) => r.name),
          spanMin: Math.round((new Date(g[j].created_at) - new Date(g[i].created_at)) / 60_000) };
    }
  }
  return best;
}

// Template copies are not byte-identical: each README carries its own repo name, so a raw hash
// missed the very case this flag was built for. Normalise: repo name ⇒ {repo}.
export function readmeSig(readme, repoName) {
  if (!readme) return null;
  const esc = repoName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const norm = readme.replace(new RegExp(esc, "gi"), "{repo}").replace(/\s+/g, " ").trim();
  let h = 0; for (let i = 0; i < norm.length; i++) h = (h * 31 + norm.charCodeAt(i)) | 0;
  return `readme:${norm.length}:${h}`;
}

// Only repos with ≥ min-1 neighbours in the time window — README is fetched for these alone,
// so a normal account costs one extra request.
export function burstCandidates(repos, windowMin = BURST_WINDOW_MIN, min = BURST_MIN) {
  const t = repos.map((r) => new Date(r.created_at).getTime());
  return repos.filter((_, i) => t.filter((x) => Math.abs(x - t[i]) <= windowMin * 60_000).length >= min);
}

async function ownerBurst(login) {
  const repos = (await gh(`/users/${login}/repos?per_page=100&sort=created`)) || [];
  const cands = burstCandidates(repos);
  // 1) Description — free (already in the list) and usually enough.
  const byDesc = creationBurst(cands.map((r) => ({ name: r.name, created_at: r.created_at, sig: r.description ? `desc:${r.description}` : null })));
  if (byDesc) return { total: repos.length, burst: byDesc };
  // 2) Normalised README — time-window candidates only, capped at 8 requests (60/hour without a token)
  const withSig = [];
  for (const r of cands.slice(0, 8)) {
    const rd = await gh(`/repos/${r.full_name}/readme`, true); // 404 ⇒ null; rate limit throws
    withSig.push({ name: r.name, created_at: r.created_at, sig: readmeSig(rd, r.name) });
  }
  return { total: repos.length, burst: creationBurst(withSig) };
}

// A tiny repo is only suspicious when the README outweighs the code. Size alone flagged small
// legitimate tools (a 20KB repo with working scripts) as "marketing without code".
// codeBytes = sum of GitHub's /languages byte counts; Markdown is not counted there.
export const TINY_KB = 60, LONG_README = 1500;
export const tinyCandidate = (sizeKB, readmeLen) => sizeKB < TINY_KB && readmeLen > LONG_README;
export const tinyWithoutCode = (sizeKB, readmeLen, codeBytes) => tinyCandidate(sizeKB, readmeLen) && codeBytes < readmeLen;

// Weight 1: a topic count says nothing about whether the topics are related, and active projects
// often fill the list. In a 30-repo topic scan it hit more genuine projects than spam repos.
export const topicFlag = (n) => (n >= 12 ? { w: 1, detail: `${n} topics (max is 20) — weak alone; check whether they are related` } : null);

const scored = (flags) => {
  const score = flags.reduce((s, f) => s + f.w, 0);
  return { score, level: score >= 7 ? "🔴" : score >= 3 ? "🟡" : "🟢" };
};

async function triage(ref) {
  const repo = await gh(`/repos/${ref}`);
  if (!repo) return { ref, error: "not found or private (404)" };

  const owner = await gh(`/users/${repo.owner.login}`);
  const releases = (await gh(`/repos/${ref}/releases?per_page=10`)) || [];
  // No .catch: a swallowed rate-limit error would hide the README and silently skip the bait checks
  const readme = (await gh(`/repos/${ref}/readme`, true)) || "";
  const contributors = await countVia(`/repos/${ref}/contributors`);
  const commits = await countVia(`/repos/${ref}/commits`);

  const repoAge = daysSince(repo.created_at);
  const ownerAge = owner ? daysSince(owner.created_at) : null;
  const topics = repo.topics || [];
  // De-duplicate: 10 releases × the same file names would flood the report
  const assets = [...new Set(releases.flatMap((r) => (r.assets || []).map((a) => a.name)))];
  const brief = (arr, n = 6) => arr.slice(0, n).join(", ") + (arr.length > n ? ` …+${arr.length - n}` : "");

  // README link hosts (as text only — never opened)
  const urls = [...readme.matchAll(/https?:\/\/[^\s)\]"'>]+/g)].map((m) => m[0]);
  const offsite = [...new Set(urls.map(hostOf).filter((h) => h && !GITHUB.test(h) && !BADGE.test(h)))];
  const offsiteDlUrls = offsiteDownloadLinks(readme);
  const offsiteDl = [...new Set(offsiteDlUrls.map(hostOf))];
  const apiKeys = [...new Set(readme.match(API_KEY_VAR) || [])].filter((k) => k !== "GITHUB_TOKEN");

  const flags = [];
  const flag = (w, id, detail) => flags.push({ w, id, detail });

  if (ownerAge !== null && owner.followers === 0 && (owner.public_repos ?? 0) <= 10)
    flag(1, "owner-solo", `owner: ${owner.public_repos} repos · 0 followers · account ${ownerAge} days old`);
  if (ownerAge !== null && ownerAge < 150)
    flag(2, "owner-fresh", `owner account is only ${ownerAge} days old (created ${owner.created_at.slice(0, 10)})`);
  if (repoAge < 30) flag(1, "repo-fresh", `repo is ${repoAge} days old`);

  if (repo.stargazers_count >= 10 && repo.forks_count === 0 && repoAge < 90)
    flag(3, "stars-bought", `${repo.stargazers_count}★ against 0 forks in ${repoAge} days — bought-stars pattern`);
  else if (repo.stargazers_count >= 200 && repo.forks_count > 0 && repo.stargazers_count / repo.forks_count > 200)
    flag(1, "stars-ratio", `star/fork ratio = ${Math.round(repo.stargazers_count / repo.forks_count)} (high; weak signal alone)`);

  const tf = topicFlag(topics.length);
  if (tf) flag(tf.w, "topic-flood", tf.detail);

  if (offsiteDl.length) flag(3, "offsite-download", `download button leaves GitHub for: ${offsiteDl.join(", ")} — avoids GitHub's scanning`);
  if (offsite.some((h) => /virustotal\.com$/.test(h)))
    flag(2, "virustotal-prop", "VirusTotal link in README as \"proof it's clean\" — a known distribution trick");

  const archives = assets.filter((n) => /\.(zip|rar|7z|exe|msi|dmg|apk)$/i.test(n));
  if (archives.length && repo.size < 100)
    flag(2, "binary-over-source", `binary release assets (${brief(archives)}) while the code is only ${repo.size}KB`);
  else if (archives.length) flag(1, "binary-asset", `binary release assets: ${brief(archives)}`);

  const arc = inRepoArchive(readme);
  if (arc) {
    const why = { "image-src": "a badge's image source is itself an archive", mislabeled: `the link «${arc.label}» leads to an archive`,
      dominant: `${arc.count} of ${arc.total} README links lead to one file` }[arc.why];
    flag(3, "in-repo-archive", `${why}: ${arc.url.replace(/^https:\/\/(?:github|raw\.githubusercontent)\.com\//, "")} — payload stored inside the repo; do not download it`);
  }

  if (tinyCandidate(repo.size, readme.length)) {
    // One extra request, spent only on the few repos small enough to need it
    const codeBytes = Object.values((await gh(`/repos/${ref}/languages`)) || {}).reduce((a, b) => a + b, 0);
    if (tinyWithoutCode(repo.size, readme.length, codeBytes))
      flag(2, "tiny-repo", `${codeBytes} bytes of code against a ${readme.length}-character README — marketing without code`);
  }
  if (!repo.language)
    flag(1, "no-source", "GitHub detects no programming language — the repo may hold no source code at all");

  const spdx = repo.license?.spdx_id ?? null;
  if (!spdx)
    flag(1, "no-license", "no licence — you may not copy files from it");
  else if (spdx === "NOASSERTION")
    // GitHub could not classify the licence: a custom one. These often restrict company use.
    flag(1, "custom-license", "custom licence GitHub cannot classify — read LICENSE; it may restrict commercial use");
  else if (/^AGPL/i.test(spdx))
    flag(1, "agpl", `licence ${spdx} — network use triggers source-sharing; read the full LICENSE for added commercial terms`);
  const commercial = readme.match(COMMERCIAL);
  if (commercial)
    flag(2, "commercial-terms", `README mentions paid terms — «${commercial[0].slice(0, 70)}»; business use may need a paid licence`);

  if (apiKeys.length)
    flag(1, "needs-api-key", `README asks for ${brief(apiKeys, 4)} — check whether the core feature is a paid external API`);

  if (commits !== null && commits <= 3 && repoAge > 2)
    flag(1, "no-history", `only ${commits} commits — no development history`);
  if (daysBetween(repo.created_at, repo.pushed_at) < 2 && repoAge > 7)
    flag(1, "single-burst", "all content pushed within 2 days, then nothing");

  // The burst check is the most request-hungry; if it fails, say so instead of scoring green
  const ob = await ownerBurst(repo.owner.login).catch((e) => ({ error: e.message }));
  if (ob.burst)
    flag(3, "creation-burst", `owner created ${ob.burst.count} repos with identical content within ${ob.burst.spanMin} min (${brief(ob.burst.names, 5)}) — search-poisoning copies`);

  // One flag for all bait found, so a single spammy README does not stack 2 points per phrase
  const baits = BAIT.map(([re, label]) => {
    const m = readme.match(re) || (repo.description || "").match(re);
    return m && `${label} «${m[0].slice(0, 60)}»`;
  }).filter(Boolean);
  if (baits.length) flag(2, "bait-phrase", baits.join(" · "));

  return {
    ref, ...scored(flags), flags,
    facts: {
      created: repo.created_at.slice(0, 10), pushed: repo.pushed_at.slice(0, 10), ageDays: repoAge,
      stars: repo.stargazers_count, forks: repo.forks_count, issues: repo.open_issues_count,
      sizeKB: repo.size, lang: repo.language, license: spdx, archived: repo.archived,
      topics: topics.length, commits, contributors, releases: releases.length,
      assets, offsiteHosts: offsite, offsiteDlUrls, apiKeys, burstChecked: !ob.error,
      owner: owner ? { login: owner.login, created: owner.created_at.slice(0, 10), repos: owner.public_repos, followers: owner.followers } : null,
      description: repo.description,
    },
  };
}

function report(r) {
  if (r.error) return console.log(`\n## ${r.ref}\n  ⚠️ ${r.error}`);
  const f = r.facts;
  const cap = (arr, n) => arr.slice(0, n).join(", ") + (arr.length > n ? ` …+${arr.length - n}` : "");
  console.log(`\n## ${r.level} ${r.ref} — flag score ${r.score}`);
  console.log(`  created ${f.created} (${f.ageDays} days ago) · last push ${f.pushed}${f.archived ? " · ARCHIVED" : ""}`);
  console.log(`  ${f.stars}★ · ${f.forks} forks · ${f.issues} issues · ${f.sizeKB}KB · ${f.lang ?? "no language"} · licence ${f.license ?? "missing"}`);
  console.log(`  ${f.commits ?? "?"} commits · ${f.contributors ?? "?"} contributors · ${f.topics} topics · ${f.releases} releases`);
  if (f.owner) console.log(`  owner ${f.owner.login}: account since ${f.owner.created} · ${f.owner.repos} repos · ${f.owner.followers} followers`);
  if (f.assets.length) console.log(`  release assets (${f.assets.length}): ${cap(f.assets, 6)}`);
  if (f.offsiteHosts.length) console.log(`  README hosts outside GitHub (${f.offsiteHosts.length}): ${cap(f.offsiteHosts, 10)}`);
  if (!f.burstChecked) console.log("  ⚠️ creation-burst NOT checked (GitHub request failed) — rerun later or with GITHUB_TOKEN");
  if (!r.flags.length) console.log("  ✅ no flags — this is not a safety certificate, only the absence of the checked signals.");
  else {
    console.log("  flags:");
    for (const fl of r.flags.sort((a, b) => b.w - a.w)) console.log(`   · [${fl.w}] ${fl.id} — ${fl.detail}`);
  }
}

// Offline self-test on real README lines (anonymised). Runs against the same constants above,
// so it cannot go stale. Run it after any change to DL_WORDS / INFRA / BADGE / COMMERCIAL.
const SELFTEST = [
  ["npm downloads stats badge", '[![npm downloads](https://img.shields.io/npm/dm/pkg.svg)](https://npmcharts.com/compare/pkg)', []],
  ["download button to a GitHub release", "[Download `app.zip`](https://github.com/o/r/releases/download/v1/app.zip)", []],
  ["VirusTotal line (has its own flag)", "Scan of the download: https://www.virustotal.com/gui/file/abc", []],
  ["Download_ badge to a throwaway github.io page", '[![](https://img.shields.io/badge/Download_App_1.1-Blue)](https://random-name-796.github.io)', ["random-name-796.github.io"]],
  ["Arabic download call to an unknown host", "[تحميل النسخة](https://files.example-cdn.test/app.exe)", ["files.example-cdn.test"]],
  ["setup badge to a file host", '[![Setup](https://img.shields.io/badge/setup-now-green)](https://mega.nz/file/xyz)', ["mega.nz"]],
  ["official PyTorch wheel index", "pip install torch --index-url https://download.pytorch.org/whl/cu126", []],
  ["model weights from HuggingFace", "Models download automatically from https://huggingface.co/org/model", []],
  ["YouTube tutorial about downloading", "Download and install steps: https://youtu.be/abc123?t=240", []],
  ["download word in prose, docs link next to it",
   "You can download the latest release on the [releases page](https://github.com/o/r/releases/latest). For GUI usage, see the [documentation](https://docs.example.test/desktop.html).", []],
  ["donate badge next to a #download link",
   '<a href="https://paypal.me/someone/usd"><img src="https://img.shields.io/badge/Donate-PayPal-green.svg" /></a> <a href="https://github.com/o/r#download"><img src="https://img.shields.io/github/v/release/o/r" /></a>', []],
  ["download word outside the link text",
   "Download and decompress [ffmpeg-static](https://www.johnvansickle.com/ffmpeg/ffmpeg-amd64-static.tar.xz), then", []],
  ["weights from an official model host", "You can download this model from [ModelScope](https://modelscope.cn/models/x/y) or [HuggingFace](https://huggingface.co/x)", []],
  ["\"Download FFmpeg\" link to ffmpeg.org", "* **Windows**: [Download FFmpeg](https://ffmpeg.org/download.html) and configure Path", []],
];
const COMMERCIAL_TEST = [
  ["AGPL with a paid commercial licence", "Licensed under AGPL-3.0. For commercial use, please purchase a commercial license.", true],
  ["enterprise licence offer", "An Enterprise License is available for teams.", true],
  ["company licence for some entities", "Note that for some entities a company license is needed.", true],
  ["plain MIT notice", "Released under the MIT License. Commercial use is permitted.", false],
];
const BAIT_TEST = [
  ["reverse proxy to a paid AI API", "Use GPT-4 for free through our reverse proxy", true],
  ["plain networking reverse proxy", "Put an nginx reverse proxy in front of the MCP server on your LAN.", false],
  ["crack language", "Includes keygen and pre-activated build", true],
  ["\"bypass:\" is not a password", "bypass: true", false],
  ["database password in config docs", "POSTGRES_PASSWORD=postgres", false],
  ["YAML password field", "password: changeme", false],
  ["archive password next to the download", "Extract the zip. Password: 2024", true],
];
const REF_TEST = [
  ["full repo URL", "https://github.com/owner/repo", "owner/repo", null],
  ["owner/repo shorthand", "owner/repo.git", "owner/repo", null],
  ["account without scheme is not a repo", "github.com/someuser", null, null],
  ["topic page URL is a topic, not a repo", "https://github.com/topics/some-topic", null, "some-topic"],
  ["org page is not a repo", "github.com/orgs/acme", null, null],
];
const KEY_TEST = [
  ["paid-API env var", "export ACME_API_KEY=your-key", ["ACME_API_KEY"]],
  ["optional GitHub token is ignored", "Set GITHUB_TOKEN to raise the rate limit", []],
  ["prose without env vars", "No API key is needed.", []],
];

const TINY_TEST = [
  ["small repo with real code", 20, 2247, 30000, false],
  ["small repo, README longer than the code", 4, 3000, 900, true],
  ["small repo, no code at all", 2, 3000, 0, true],
  ["small repo, short README", 5, 400, 0, false],
  ["large repo is out of scope", 500, 9000, 0, false],
];
const TOPIC_TEST = [["11 topics", 11, null], ["12 topics weigh 1, not 2", 12, 1], ["20 topics weigh 1", 20, 1]];

function selftest() {
  let pass = 0;
  for (const [name, line, expect] of SELFTEST) {
    const got = offsiteDownloadHosts(line);
    const ok = JSON.stringify(got) === JSON.stringify(expect);
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} download: ${name}${ok ? "" : `\n     expected=${JSON.stringify(expect)} got=${JSON.stringify(got)}`}`);
  }
  for (const [name, text, expect] of COMMERCIAL_TEST) {
    const ok = COMMERCIAL.test(text) === expect;
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} licence: ${name}`);
  }
  for (const [name, text, expect] of BAIT_TEST) {
    const ok = BAIT.some(([re]) => re.test(text)) === expect;
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} bait: ${name}`);
  }
  for (const [name, input, ref, topic] of REF_TEST) {
    const ok = parseRef(input) === ref && topicOf(input) === topic;
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} input: ${name}${ok ? "" : ` — ref=${parseRef(input)} topic=${topicOf(input)}`}`);
  }
  for (const [name, text, expect] of KEY_TEST) {
    const got = [...new Set(text.match(API_KEY_VAR) || [])].filter((k) => k !== "GITHUB_TOKEN");
    const ok = JSON.stringify(got) === JSON.stringify(expect);
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} api-key: ${name}${ok ? "" : ` — expected=${JSON.stringify(expect)} got=${JSON.stringify(got)}`}`);
  }
  for (const [name, size, readmeLen, code, expect] of TINY_TEST) {
    const ok = tinyWithoutCode(size, readmeLen, code) === expect;
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} tiny: ${name}`);
  }
  for (const [name, n, expect] of TOPIC_TEST) {
    const ok = (topicFlag(n)?.w ?? null) === expect;
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} topics: ${name}`);
  }
  const at = (m) => new Date(Date.UTC(2026, 8, 21, 8, 59) + m * 60_000).toISOString();
  const mk = (n, gap, sig) => Array.from({ length: n }, (_, i) => ({ name: `r${i}`, created_at: at(i * gap), sig: typeof sig === "function" ? sig(i) : sig }));
  const BURST = [
    ["13 copies with one README within a minute", mk(13, 0.08, "readme:x"), 13],
    ["org migrated 10 repos at once, different content", mk(10, 0.5, (i) => `readme:${i}`), null],
    ["5 identical repos a day apart", mk(5, 1440, "readme:x"), null],
    ["only 4 identical copies (below threshold)", mk(4, 1, "readme:x"), null],
    ["no README and no description — no evidence", mk(8, 1, null), null],
    ["template README carrying each repo's name ⇒ identical after normalising",
      mk(6, 0.5, null).map((r) => ({ ...r, sig: readmeSig(`Demo https://hf.co/spaces/acct/${r.name} · ${r.name} docs`, r.name) })), 6],
    ["genuinely different READMEs stay different after normalising",
      mk(6, 0.5, null).map((r, i) => ({ ...r, sig: readmeSig(`Project ${r.name}: feature ${i * 7}`, r.name) })), null],
    ["burst of 6 inside an account with other repos", [...mk(6, 1, "desc:Same AI"), ...mk(4, 1, (i) => `readme:o${i}`)], 6],
  ];
  for (const [name, repos, expect] of BURST) {
    const got = creationBurst(repos)?.count ?? null;
    const ok = got === expect;
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} burst: ${name}${ok ? "" : ` — expected=${expect} got=${got}`}`);
  }
  const PAY = "https://short.example.test/abc", VENDOR = "https://www.vendor.example.test/products/app";
  const it = (owner, age, urls) => ({ ref: `${owner}/r`, owner, ownerAgeDays: age, urls });
  const CAMP = [
    ["5 fresh accounts, one shared download link", ["acct1", "acct2", "acct3", "acct4", "acct5"].map((o) => it(o, 33, [PAY])), 5],
    ["3 old accounts pointing at the vendor's official page", [it("a", 900, [VENDOR]), it("b", 1500, [VENDOR]), it("c", 400, [VENDOR])], 0],
    ["only 2 fresh accounts (below threshold)", [it("a", 20, [PAY]), it("b", 30, [PAY])], 0],
    ["2 fresh + 3 old with the same link", [it("a", 20, [PAY]), it("b", 30, [PAY]), it("c", 900, [PAY]), it("d", 900, [PAY]), it("e", 900, [PAY])], 0],
    ["one account with three repos is not cross-account", [0, 1, 2].map((i) => ({ ...it("solo", 10, [PAY]), ref: `solo/r${i}` })), 0],
    ["different links on the same host are not grouped", [it("a", 10, [PAY]), it("b", 10, [PAY + "x"]), it("c", 10, [PAY + "y"])], 0],
  ];
  for (const [name, items, expect] of CAMP) {
    const got = crossOwnerCampaigns(items).size;
    const ok = got === expect;
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} campaign: ${name}${ok ? "" : ` — expected=${expect} got=${got}`}`);
  }
  const RAW = "https://github.com/o/r/raw/refs/heads/main";
  const other = (n) => Array.from({ length: n }, (_, i) => `[doc ${i}](https://example.test/${i})`).join(" ");
  const ARCHIVE = [
    ["two HTML buttons are the whole README, both to one zip",
      `<a href="${RAW}/net/App-Free-v2.5-beta.5.zip" style="x">📥 Download Now - Free</a> <a href="${RAW}/net/App-Free-v2.5-beta.5.zip">🚀 Download</a>`, "dominant"],
    ["3 of 5 links go to one zip", `[Get](${RAW}/a/T-v1.4.zip) [here](${RAW}/a/T-v1.4.zip) [now](${RAW}/a/T-v1.4.zip) ${other(2)}`, "dominant"],
    ["relative link to one file dominates", "[Download](dist/setup.exe) [Get it](dist/setup.exe)", "dominant"],
    ["\"GitHub issues\" link leads to a zip", `[GitHub issues](${RAW}/.idea/inspectionProfiles/app-1.4.zip) ${other(9)}`, "mislabeled"],
    ["\"Visit the Releases Page\" leads to a zip", `[Visit the Releases Page](${RAW}/faucet/App-v3.zip) ${other(9)}`, "mislabeled"],
    ["the badge image source is itself a zip", `[![Download App](${RAW}/uncustomable/App.zip)](${RAW}/uncustomable/App.zip) ${other(9)}`, "image-src"],
    ["dataset linked twice among 7 links", `[data-v1.zip](${RAW}/data/data-v1.zip) [data-v1.zip](${RAW}/data/data-v1.zip) ${other(5)}`, null],
    ["script bundle linked twice among exactly 4 links", `[zip](${RAW}/Scripts.zip) [here](${RAW}/Scripts.zip) ${other(2)}`, null],
    ["one honest in-repo download link", `[Download for Windows V.1.1](${RAW}/app.zip)`, null],
    ["\"64bits Release\" names a build, not the releases page", `[64bits Release](${RAW}/download/x64.zip) [32](${RAW}/download/x86.zip)`, null],
    ["add-on list: many different files", Array.from({ length: 6 }, (_, i) => `[Download](${RAW}/p${i}.zip)`).join(" "), null],
    ["real release asset (has its own flag)", "[Releases](https://github.com/o/r/releases/download/v1/a.zip) [Download](https://github.com/o/r/releases/download/v1/a.zip)", null],
    ["release asset through a relative link", "[Releases](../../releases/download/v1/a.zip) [Download](../../releases/download/v1/a.zip)", null],
    ["GitHub source snapshot /archive/", "[Download](https://github.com/o/r/archive/refs/heads/main.zip) [zip](https://github.com/o/r/archive/refs/heads/main.zip)", null],
  ];
  for (const [name, readme, expect] of ARCHIVE) {
    const got = inRepoArchive(readme)?.why ?? null;
    const ok = got === expect;
    if (ok) pass++;
    console.log(`${ok ? "✅" : "❌"} archive: ${name}${ok ? "" : ` — expected=${expect} got=${got}`}`);
  }
  const total = ARCHIVE.length + SELFTEST.length + COMMERCIAL_TEST.length + BAIT_TEST.length + REF_TEST.length + KEY_TEST.length + TINY_TEST.length + TOPIC_TEST.length + BURST.length + CAMP.length;
  console.log(`\n${pass}/${total} passed`);
  process.exitCode = pass === total ? 0 : 1;
}

// Headers and notes go to stderr in --json mode, so stdout is exactly one JSON document
const info = (msg) => (asJson ? console.error : console.log)(msg);
const TOPIC_CAP_NO_TOKEN = 6;

async function main() {
  if (!args.length) {
    console.error("usage: repo_triage.mjs <url|owner/repo|github.com/user|github.com/topics/name> [...] | --topic <name> | --selftest  [--json]");
    process.exitCode = 2;
    return;
  }
  const accounts = [];
  const results = [];
  try {
    let refs = [];
    const ti = args.indexOf("--topic");
    const topic = ti !== -1 ? args[ti + 1] : args.map(topicOf).find(Boolean);
    if (ti !== -1 && !topic) throw new Error("--topic needs a topic name");
    if (topic) {
      const r = await gh(`/search/repositories?q=topic:${encodeURIComponent(topic)}&per_page=30`);
      refs = (r?.items || []).map((i) => i.full_name);
      info(`# topic \`${topic}\` — ${r?.total_count ?? 0} repos`);
      if (!refs.length) info("  (no repos — a topic page existing does not mean anything is in it)");
      if (!process.env.GITHUB_TOKEN && refs.length > TOPIC_CAP_NO_TOKEN) {
        info(`  (no GITHUB_TOKEN: scanning the first ${TOPIC_CAP_NO_TOKEN} of ${refs.length} to stay inside 60 requests/hour; set a token for the full page)`);
        refs = refs.slice(0, TOPIC_CAP_NO_TOKEN);
      }
    } else {
      refs = args.map(parseRef).filter(Boolean);
      // An account link without a repo (github.com/<login>) ⇒ check the account: creation burst + owner facts
      const owners = args.filter((a) => !parseRef(a))
        .map((a) => String(a).match(/github\.com\/([A-Za-z0-9-]+)\/?$/i)?.[1]).filter((l) => l && !NOT_OWNER.test(l));
      for (const login of owners) {
        const o = await gh(`/users/${login}`);
        if (!o) { accounts.push({ owner: login, error: "account not found (404)" }); info(`\n## ${login}\n  ⚠️ account not found (404)`); continue; }
        const ob = await ownerBurst(login);
        const res = { owner: login, type: o.type, created: o.created_at.slice(0, 10), ageDays: daysSince(o.created_at),
          repos: o.public_repos, followers: o.followers, burst: ob.burst };
        accounts.push(res);
        if (!asJson) {
          console.log(`\n## ${ob.burst ? "🟡" : "🟢"} account ${login} (${o.type})`);
          console.log(`  created ${res.created} (${res.ageDays} days ago) · ${o.public_repos} repos · ${o.followers} followers`);
          console.log(ob.burst
            ? `   · [3] creation-burst — ${ob.burst.count} repos with identical content within ${ob.burst.spanMin} min: ${ob.burst.names.join(", ")}`
            : "  ✅ no creation burst — only this signal is absent; not a safety certificate.");
        }
      }
      if (!refs.length && !owners.length) throw new Error("could not read any repo, account or topic link from the arguments");
      if (refs.length) info(`# repo_triage — ${refs.length} repo(s)`);
    }

    // Per-repo errors never discard what was already scanned. On a rate limit, stop and list the rest.
    for (const [i, ref] of refs.entries()) {
      try {
        results.push(await triage(ref));
      } catch (e) {
        results.push({ ref, error: e.message });
        if (RATE.test(e.message)) {
          for (const rest of refs.slice(i + 1)) results.push({ ref: rest, error: "not scanned — rate limit reached" });
          break;
        }
      }
    }

    // Batch flag: the same off-GitHub download link across ≥3 different fresh accounts
    const camp = crossOwnerCampaigns(results.filter((r) => !r.error).map((r) => ({
      ref: r.ref, owner: r.facts.owner?.login ?? r.ref.split("/")[0],
      ownerAgeDays: r.facts.owner ? daysSince(r.facts.owner.created) : null, urls: r.facts.offsiteDlUrls,
    })));
    for (const r of results) {
      const c = camp.get(r.ref);
      if (!c) continue;
      r.flags.push({ w: 3, id: "cross-owner-campaign",
        detail: `same download link ${c.url} on ${c.owners.length} different fresh accounts in this batch (${c.owners.slice(0, 5).join(", ")}${c.owners.length > 5 ? " …" : ""}) — coordinated campaign` });
      Object.assign(r, scored(r.flags));
    }
  } catch (e) {
    console.error(`✖ ${e.message}`);
    // Not process.exit(): on Windows it can crash libuv while fetch sockets are still closing.
    process.exitCode = 1;
  }

  if (asJson) {
    if (accounts.length || results.length) console.log(JSON.stringify({ accounts, repos: results }, null, 2));
  } else if (results.length) {
    results.forEach(report);
    console.log(
      "\n---\n🔴 ≥7 · 🟡 3–6 · 🟢 <3 — flags, not a verdict. 🟢 means the checked signals did not" +
        " appear, not that the repo is safe. Finish with the manual checks in SKILL.md."
    );
  }
  if (results.some((r) => r.error && RATE.test(r.error))) process.exitCode = 1;
}

if (args.includes("--selftest")) selftest();
else await main();
