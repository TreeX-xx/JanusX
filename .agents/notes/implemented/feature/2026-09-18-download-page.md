# Agent Note: JanusX download page

Status: implemented

## Problem

Visitors need to choose a Windows package, understand installation and see the current application before downloading. The installation page needs to show the same workbench and Janus companion that readers see in the Chinese README.

## Decision

The static gh-pages site introduces JanusX as one workspace for terminals and conversations. The first screen provides an immediate Windows installer action, followed by an expanding brand visual, package selection, three setup steps, product captures and support links. Setup is explained as installing the application, opening a local project and connecting an installed CLI. Supported CLI sessions can switch between Terminal and Conversation; interactions depend on the CLI. AI CLIs require their own installation and login or model configuration. The roundtable is identified as an optional plugin.

The established design remains a neutral light canvas with restrained red accents, self-hosted Urbanist and system CJK faces. The opening uses original local artwork in `assets/intro-atmosphere.svg`. Gel pill controls, clay surfaces and one-time entrance reveals provide consistent styling. Product captures use text/image rows on desktop and stack below 855px. Every image has alternative text, actual dimensions and a full-size image link; feature images load lazily.

The introduction and dark brand panel share 24px gutters and 28px corners, becoming 10px and 22px on mobile. The desktop particle companion expands into the workspace through a reversible sticky scroll stage. CSS and `hero.js` share the compact breakpoint `(max-width: 855px), (max-height: 768px)`. Small screens, short windows and reduced-motion visitors get a static layout. Canvas drawing sleeps between idle gestures and pauses outside the viewport. Without JavaScript the inline companion SVG and workspace image remain visible, while view controls stay hidden. Mobile keeps the installer action in the first viewport.

The dark hero displays the default clipped-corner companion with its orange backplate and two eyes. Its particle mask samples the same panel path and eye positions as the SVG fallback. The three preview buttons show the workbench, Git review and roundtable. Each selection updates the caption, dimensions, image description and original-image links after decoding. The lower tour presents the Git workflow and the roundtable minutes. Visitors who prefer reduced motion see the Git recording’s last frame and can open the animation themselves.

Release lookup selects explicitly named JanusX Windows x64 assets and validates their GitHub download origin. Installer and portable cards show release size and date. The first-screen installer action shares the package section's URL and fallback state. A 404 means no public stable release; network errors, timeouts and rate limits show unavailable metadata. Missing packages and disabled JavaScript leave release-history links usable. The macOS section links to the Apple Silicon disk image and release notes.

## Asset maintenance

The production inputs come from the sibling application's Chinese README in `docs/assets/readme/zh-CN/`. The workbench and Git review were captured in Electron using the Fieldnotes sample project. The roundtable screenshot shows the current renderer with local meeting data. Model replies use local demonstration content. Details are recorded in the application's `.agents/notes/desktop/readme-showcase.md`.

Run `node scripts/import-current-ui.mjs` with the app checkout alongside the site, or set `JANUSX_APP_ROOT` to the app checkout. The importer copies both PNGs and the Git GIF byte for byte. It uses the app's Playwright Chromium to decode the GIF's final frame into a static PNG. The branch-local manifest records each source, size and SHA-256.

## Verification

The December refresh was checked with the download and hero suites in local Chromium. Checks cover release fallback, preview switching and failed image loads, compact widths down to 320px, reduced motion and the JavaScript-disabled version. The three README media files also match their source hashes.

On 2026-11-14 Main ran `node tests/download.test.cjs` and `node tests/hero.test.cjs`, with `JANUSX_PLAYWRIGHT` pointing to the sibling app's Playwright installation. The download suite passed ten scenarios covering release success and failure, architecture exclusion, no JavaScript, reduced motion, current image hashes and dimensions, original-image links and five viewport bounds. The hero suite passed nine checks covering the first-screen action, particle settling and idle behavior, pointer response, scroll expansion/reversal, all four previews, failed-image preservation, three compact sizes, reduced motion and no-JavaScript fallback. Both reported no page errors. Main visually inspected the expanded desktop workspace and mobile controls. Preview captures are outside the site at `%TEMP%/janusx-install-current-ui`. These are local checks.
