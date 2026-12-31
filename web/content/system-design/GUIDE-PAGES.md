# Writing a concept, pattern or technology page

One Markdown file per page in `content/system-design/guides/<kind>/<slug>.md`, where kind is `concepts`, `playbooks` (shown as Patterns) or `technologies`, and the slug is the folder name (concepts) or file name (playbooks, technologies) of the existing page. It replaces the old content on the page. The title and URL already exist.

**Read `guides/technologies/redis-as-derived-state.md` first.** The owner approved it as the bar. Also follow the Voice, Accuracy, Never publish and diagram rules in `ARTICLE-GUIDE.md`.

## Purpose

A reader with one to two years of experience should finish able to explain the thing, choose it or reject it in a design, and survive the follow-up questions. These pages are the foundation the problem articles link to, so teach the mechanism fully here.

## Shape

Opening (no heading): two or three sentences, then `> **The answer in 30 seconds.** ...`.

Use these `##` headings, with your own `###` subsections:

| Concepts | Patterns | Technologies |
|---|---|---|
| `## Why it matters` | `## The problem` | `## When to reach for it` |
| `## How it works` | `## Solutions, simplest first` | `## How it works` |
| `## Choosing and trade-offs` | `## Hard parts` | `## Scaling and failure` |
| `## Failure modes` | `## Trade-offs` | `## When not to use it` |
| `## Common interview mistakes` | `## Common interview mistakes` | `## Common interview mistakes` |
| `## 60-second recall` | `## 60-second recall` | `## 60-second recall` |

You may add `##` sections between them where the topic needs it (the Redis page adds data structures and core patterns).

- **Core:** 1,400 to 3,000 words. Then three to five `:::depth Senior|Staff | Title | takeaway` blocks of 150 to 300 words.
- **Show the mechanism:** code, commands, SQL, a worked calculation or a comparison table.
- **At least one figure:** a `board` block (see ARTICLE-GUIDE.md) or a `diagram` block.
- **Connect it:** link at least two related guides, and at least two problems under `/system-design/problems/<slug>` where the reader can see it applied, at the point where it is relevant.
- Patterns explain when to use each option and what pushes you to the next one. Technologies are honest about limits and numbers.

## Sources and originality

Read the existing page (`content/system-design/core-concepts/<slug>/content.tsx`, `playbooks/<slug>.tsx` or `technologies/<slug>.tsx`) and keep every useful fact in it.

A third-party course export may be used only to see which topics a good page covers and how deep it goes. Write from your own understanding, with your own structure, examples, names and numbers. Never copy or paraphrase its sentences, and do not follow its outline.

## Check

```
bun scripts/validate-articles.ts <slug> [<slug>...]
bun scripts/check-originality.ts <reference-file>
bun scripts/render-board.ts guides/<kind>/<slug> /tmp/boards
```
