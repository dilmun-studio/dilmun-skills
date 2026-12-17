# Patterns seen in real repos

Each pattern below came from a repo that was actually vetted and rejected. Names are left out on purpose:
the accounts change, the patterns repeat.

## 1. The "looks free" licence

**What you see:** an AGPL-3.0 badge, "open source" in the tagline.
**What the licence says:** a paragraph that any commercial or internal company use needs a paid
licence, sometimes with a pricing link.
**Why it catches people:** AGPL is a real open-source licence, so the badge looks fine. The extra terms
sit in the LICENSE file or a README section further down.
**Check:** read the whole LICENSE file and search the README for "commercial", "enterprise", "license".
If you work for a company, that is commercial use.

## 2. The thin client for a paid API

**What you see:** an MIT-licensed "free, open-source" generator (video, images, shorts…), a nice demo.
**What is behind it:** every feature calls one external paid API. The README asks for
`SOMESERVICE_API_KEY`, shows a "Powered by" badge, and links to a paid plan or a "white label" offer.
**Why it matters:** the code is free; the product is not. There is usually no engineering idea to take
either — the repo is a front end.
**Check:** search the README and `.env.example` for `_API_KEY`. Open the main source file and see what
it calls.

## 3. The README-only delivery repo

**What you see:** a README that copies the description of a well-known legitimate tool, a detailed
"system requirements" section, and a big Download button.
**What is behind it:** no source code at all. The button goes to an external page (often a throwaway
`*.github.io` site or a file host), and the repo holds a folder with an odd name containing a zip or exe.
**Why it works:** the system-requirements list makes it feel like real software; the GitHub URL makes
it feel reviewed.
**Check:** `curl -s https://api.github.com/repos/<owner>/<repo>/contents` (or the file tree in the
browser) — names and sizes only, nothing downloaded. Zero source files + external download
+ odd folder = likely scam. Do not download the archive to "take a look".

## 4. Topic flooding

**What you see:** a GitHub topic page full of zero-star repos from accounts with random-looking names.
**What is behind it:** each repo carries 15+ unrelated topics so it appears in as many searches as
possible, with vague marketing text ("Access the X AI model… free desktop app").
**Check:** treat the topic page as untrusted. Run `--topic <name>` and look for `topic-flood`,
`owner-fresh`, and `creation-burst` across the batch.

## 5. Creation bursts and cross-account campaigns

**Creation burst:** one account creates a dozen repos with the same README within a few minutes, each
with a different keyword-stuffed name. Any single repo looks ordinary; the account shows the pattern.

**Cross-account campaign:** several fresh accounts each publish a "cracked" version of a paid desktop
app. Every README is reworded, so text fingerprints miss them. The constant is the download link — the
same short link appears in all of them.

**Check:** pass several repos (or a topic) in one run. The scanner groups download links across fresh
accounts automatically.

## 6. Unsafe install paths

- `curl https://unknown-domain/install.sh | bash` — read the script before running it, every time.
- A VS Code extension (VSIX) from a site instead of the marketplace.
- A tool that modifies another app's installed files ("patches your agent to add…"), or auto-updates
  without signed releases.

Any of these is a reject unless you have read and understood the code it runs.

## 7. The copied project with a swapped archive

**What you see:** a believable README of a real open-source project, with real source files next to it.
**What is behind it:** the project was copied and every link replaced in bulk with one archive committed
inside the repo, such as `…/raw/refs/heads/main/<odd folder>/Software-v3.6.zip`. "Releases page",
"GitHub issues", and even the badge images point at that zip.
**Why it works:** the download stays on github.com, so it looks official, and there is source code to look at.
**Check:** hover every button. If "Releases" does not go to `/releases`, stop. Search GitHub for the project
name and find the original repo. The scanner reports this as `in-repo-archive`.
**Known gap:** a bare archive URL in the text with no link around it (`pip install -r https://…/app.zip`)
is not caught.

## 8. False positives the scanner already avoids

These looked like flags in early versions and are now excluded — useful to know when you read a README
yourself:

- "npm downloads" badges (plural "downloads" is a stat, not a button).
- Links to `download.pytorch.org`, `huggingface.co`, `ffmpeg.org`, package registries, and CI badges.
- The word "download" in a sentence next to an unrelated docs or donate link — only the link's own text
  counts.
- A small repo that does hold code — `tiny-repo` compares the README with the bytes of code, not with
  the repo size.
- A dataset, driver, or template zip committed in the repo — an archive counts only when the README's links
  are mislabeled or mostly lead to that one file.

Still expect a genuine new project to score 🟡: a fresh account with no followers is a fact about it,
and you have no track record to lean on. Read the code instead.

Known false positive that remains: a genuine project whose download button points to its own website
gets `offsite-download`, and a newly created organisation adds `owner-fresh`. Together they can reach 🔴
on a popular, active repo. Check its commit history, contributors, and forks before you call it a scam.
