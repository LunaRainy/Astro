# Fuwari UI adaptation (experimental branch)

This branch adapts the component patterns from [Fuwari](https://github.com/saicaca/fuwari), particularly its PostCard, PostMeta, Profile, WidgetLayout, ButtonLink, Navbar and Pagination components. The source reference is upstream commit [`6d39b0d`](https://github.com/saicaca/fuwari/commit/6d39b0dec41282e7852e23e032998a5789abee28) inspected on 2026-12-10; no upstream runtime dependencies or assets are installed.

- Keep the original colors, fonts, site background, wallpaper choices, article copy, routes, fixed left/list layout, and all existing JavaScript behaviors.
- Cards use borderless paper surfaces, title accent bars, metadata icons and a desktop enter affordance. The enter affordance is decorative inside the existing full-card anchor; it is not an extra tab stop.
- Sidebar uses separated paper surfaces and the existing avatar asset, framed as a square portrait. Existing reading navigation remains intact and includes the reading-notes route. Social icons retain accessible names.
- Existing pagination algorithm, URL semantics and disabled buttons are unchanged.
- Mobile uses the existing single column and does not show the desktop enter affordance. Journals retain their simpler typography and structure.
- No production deployment is requested; review this branch before merging. The preview's additional tag widget and search/settings redesign are deferred; existing search and settings remain operational.

Verification: run npm run verify and the existing guarded browser suite (see AGENTS.md). Review all four wallpaper modes, both themes, keyboard navigation and list spacing at 360/768/1024/1440 px.
