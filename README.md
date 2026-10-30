# dilmun-skills

Open-source **Claude Code skills, agents, and plugins** by [Dilmun (دلمون)](https://github.com/dilmun-studio) — a software & design studio.

This repository is a [Claude Code plugin marketplace](https://code.claude.com/docs/en/plugin-marketplaces): each product lives in its own folder under `plugins/` and is registered in `.claude-plugin/marketplace.json`.

## Install

```
/plugin marketplace add dilmun-studio/dilmun-skills
/plugin install <plugin-name>@dilmun-skills
```

## Products

| Plugin | What it does |
| --- | --- |
| [`transcript-cut`](plugins/transcript-cut/skills/transcript-cut/README.md) | Edit talking-video / voice-over footage by its transcript — cut fillers, silences and retakes at word precision. Local and key-free, Arabic-first. |
| [`karaoke-captions`](plugins/karaoke-captions/skills/karaoke-captions/README.md) | Arabic-first word-timed karaoke captions + voiceover in one pass, with correct right-to-left word order. No speech recognition, no GPU, no API key. |
| [`repo-vetting`](plugins/repo-vetting/skills/repo-vetting/README.md) | Vet a GitHub repo before installing or copying from it — measured red flags from metadata only, plus guided licence and paid-API checks. Downloads nothing, key-free. |

## Principles

- **Key-free by default** — every product works without paid API keys; paid integrations, if any, are optional and off by default.
- **Small and self-contained** — the least code that solves the problem, no bundled frameworks.
- **Tested claims only** — anything the README states has been verified.

## Repository layout

```
.claude-plugin/marketplace.json   # marketplace manifest (registry of all plugins)
plugins/<name>/                   # one self-contained plugin per folder
  .claude-plugin/plugin.json      #   plugin manifest
  skills/<skill-name>/SKILL.md    #   skills (model-invoked)
  commands/ agents/ hooks/        #   optional components
```

## ملخص بالعربية

مستودع **دلمون** للمنتجات مفتوحة المصدر: سكلز ووكلاء وإضافات لـ Claude Code، منشورة كسوق إضافات (plugin marketplace) — كل منتج بمجلد مستقل تحت `plugins/`، مجاني وبلا مفاتيح مدفوعة، برخصة MIT.

---

Built by Dilmun — the team behind [Iraq Work Community](https://iqworkcommunity.com/?utm_source=github&utm_medium=readme&utm_campaign=dilmun-skills), Iraq's job and free-learning community.

MIT License — © 2026 Dilmun (دلمون) · [iqworkcommunity.com](https://iqworkcommunity.com/?utm_source=github&utm_medium=readme&utm_campaign=dilmun-skills)
