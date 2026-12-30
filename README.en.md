# Qing Notes

[ZH](README.md) · **English**

A personal blog by 红叶清雨, focused on social science research and workers’ rights, with personal essays and chromatic harmonica scores. Built with Astro, TypeScript and Markdown.

[Blog](https://lunarainy.github.io/Astro/) · [Deployment status](https://github.com/LunaRainy/Astro/actions)

## Run locally

Node.js 24 and Git.

```bash
git clone https://github.com/LunaRainy/Astro.git
cd Astro
npm ci
npm run dev
```

Default URL: <http://localhost:4173/>.

## Write a post

Edit Markdown in `src/content/posts/`, or create a new post:

```bash
npm run new:post -- "Post title" --kind=log --slug=my-note
```

`kind`: `tech` (technology), `life` (life), `log` (journal), `reading` (reading notes).

Set `draft: false` to publish. Draft source files are still visible in a public repository.

## Edit and publish

In an existing local clone, sync before editing:

```bash
git switch main
git pull --ff-only
```

Edit and preview your changes, then commit:

```bash
git status
git add src/content/posts/my-note.md
git commit -m "Update article"
git push origin main
```

Replace the path after `git add` with the files you changed. Pushes to main build and deploy automatically. Markdown-only changes use the fast validation path; engineering changes run the full checks.

## Key files

| Content                                                 | Path                                           |
| ------------------------------------------------------- | ---------------------------------------------- |
| Site info and navigation                                | `src/config/site.ts`, `src/config/sections.ts` |
| Editorial picks, interests, topics and related projects | `src/config/topics.ts`                         |
| Appearance and layout                                   | `src/config/presentation.ts`, `src/styles/`    |
| Posts                                                   | `src/content/posts/`                           |
| Projects, notes and music                               | `src/data/`                                    |
| Public images and assets                                | `public/`                                      |

The homepage uses `homePicks` for reading order and `homeReadingTags` for the sidebar. A topic can provide a lead question and search aliases. Posts can include [source notes and footnotes](docs/WRITING.md#资料与脚注). Drafts and samples marked `demo: true` stay out of public listings.

Run `npm run verify` for local checks. For initial deployment, select GitHub Actions as the Pages source.

[Writing](docs/WRITING.md) · [Deployment](docs/DEPLOYMENT.md) · [Browser testing safety](docs/BROWSER-SAFETY.md) (read before running E2E; linked docs are in Chinese)
