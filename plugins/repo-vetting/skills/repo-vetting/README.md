# repo-vetting

Vet a GitHub repo before you install it, run it, or copy from it. A key-free scan reads only GitHub
metadata — it downloads nothing and runs nothing — and prints measured red flags: download buttons that
leave GitHub, payload archives hidden inside the repo, bought stars, keyword-stuffed topics, accounts that mass-create identical repos, binaries
with no source, crack and "free API key" bait. The skill then walks you through the checks a script
cannot make: licence traps, thin clients for paid APIs, and unsafe install methods.

```
node scripts/repo_triage.mjs https://github.com/owner/repo
node scripts/repo_triage.mjs https://github.com/topics/some-topic   # vet a topic page
node scripts/repo_triage.mjs --selftest                # offline check of the detectors
```

Every flag is printed with the number behind it, and the script never gives a verdict: 🟢 means the
checked signals were absent, not that the repo is safe. The patterns come from real repos that were
vetted and rejected — see `references/patterns.md`.

Requirements: Node 18+. No API key; `GITHUB_TOKEN` is optional and only raises GitHub's rate limit
(60 requests/hour without it, about 4–8 repos). If the limit runs out mid-batch, the repos already
scanned are still reported.

## ملخص بالعربية

افحص أي ريبو على GitHub قبل أن تثبّته أو تنسخ منه. السكربت يقرأ بيانات GitHub الوصفية فقط، لا ينزّل شيئاً ولا يشغّل شيئاً، ويطبع إشارات الخطر مع الرقم الذي أنتج كل واحدة: زر تحميل يخرج من GitHub، أرشيف مخبّأ داخل المستودع تقود إليه روابط مضلِّلة، نجوم مشتراة، حشو وسوم، حسابات تنشئ نسخاً متطابقة بالجملة. ثم يرشدك السكل إلى ما لا يفحصه سكربت: فخاخ الرخص، والأغلفة المجانية لخدمات مدفوعة، وطرق التثبيت غير الآمنة.

Built by **دلمون (Dilmun)**, the team behind [Iraq Work Community](https://iqworkcommunity.com/?utm_source=github&utm_medium=readme&utm_campaign=repo-vetting). MIT licensed.
