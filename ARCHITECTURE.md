# Architecture

Wezzkit is one Chrome Manifest V3 extension for page capture, GitHub reading and everyday browser tools, so that people need [fewer extensions](PRODUCT.md). There is no backend: a service worker, content scripts and a few extension pages work against the open page, Chrome's APIs and, for some tools, GitHub or ACRCloud.

[README.md](README.md) describes the features and permissions. [AGENTS.md](AGENTS.md) has commands and conventions.

## Topology

```mermaid
flowchart LR
    subgraph ext["Extension pages"]
        UI["Popup and side panel"]
        MUSIC["Music tab"]
        PROTO["prototype.html"]
        FRAME["prototype-frame.html (sandbox)"]
    end
    subgraph tab["Web page"]
        SITE["Site scripts"]
        CLIP["Clipper script"]
        GH["GitHub script"]
        DIAG["Diagram chunks"]
    end
    BG["Service worker"]
    STORE[("chrome.storage")]
    GITHUB["GitHub"]
    ACR["ACRCloud"]

    UI -->|"tool messages"| SITE
    UI -->|"capture requests"| CLIP
    UI -->|"status, gallery, read"| GH
    UI -->|"redirects, picture in picture"| BG
    UI -->|"open for this tab"| MUSIC
    CLIP -->|"picked element"| BG
    BG -->|"capture results"| UI
    BG -->|"quick capture"| CLIP
    GH -->|"raw files, PNG, downloads"| BG
    GH -->|"pages and re-run forms"| GITHUB
    GH -->|"lazy import"| DIAG
    GH -->|"preview frame"| PROTO
    PROTO -->|"fetch file"| BG
    PROTO -->|"post HTML"| FRAME
    BG -->|"fetch with session"| GITHUB
    MUSIC -->|"10 s of tab audio"| ACR
    ext <-->|"settings, state"| STORE
    BG <-->|"state, histories"| STORE
    SITE -->|"reads settings"| STORE
    GH <-->|"switches, view preferences"| STORE
```

| Part | Job | Lives in |
|---|---|---|
| Popup and side panel | Toolbox, cookie and CSS editors, preferences, Markdown capture | `src/ui/` |
| Music tab | Records tab audio and calls ACRCloud. A tab, so recording survives the popup closing | `src/ui/Music.tsx`, `src/ui/music-service.ts` |
| Service worker | Tab cleanup, redirect traces, picture in picture, capture shortcuts and menus, GitHub fetches and downloads | `src/background/index.ts`, which starts `browser/`, `clipper/` and `github/` `background.ts` |
| Site scripts | Dark mode, custom CSS, cookie banners, focus modes, JSON and Google helpers | `src/browser/*.js`, matched to sites in [manifest.json](manifest.json) |
| Clipper script | Extracts or picks page content | `src/clipper/content.ts` |
| GitHub script | Lightbox, expanders, Markdown reader, CI bottlenecks and re-run, merge panel | `src/github/entry.js` |
| Diagram chunks | Mermaid, loaded only when a document has a diagram | `src/github/diagrams.js` |
| Prototype pages | Fetch and run an HTML prototype away from GitHub and the extension | `src/prototype/` |

## Main flow: page capture

Content scripts extract the page. The side panel renders and edits the Markdown, and the worker handles captures that start without the panel.

```mermaid
sequenceDiagram
    participant P as "Side panel"
    participant W as "Service worker"
    participant C as "Clipper script"
    participant S as "Session storage"
    alt "Smart extract or full page"
        P->>C: "CLIPPER_EXTRACT"
        C-->>P: "capture"
        P->>S: "save for this tab"
    else "Pick element"
        P->>C: "CLIPPER_PICK with request id"
        C->>W: "CLIPPER_SELECTED"
        W->>S: "save for this tab"
        W->>P: "CLIPPER_RESULT"
    else "Shortcut or context menu"
        W->>C: "CLIPPER_EXTRACT"
        C-->>W: "capture"
        W->>S: "save for this tab"
        W->>P: "CLIPPER_RESULT, if open"
        W->>C: "inject clipboard copy into the page"
    end
```

A result is accepted only if its tab and URL still match, and a panel request also checks the request id. Without those checks, navigating or switching tabs mid-capture would show one page's content against another.

## Boundaries and constraints

### Trust

| Rule | What breaks otherwise |
|---|---|
| Prototype HTML renders only in `prototype-frame.html`, a manifest `sandbox` page with an opaque origin | Untrusted scripts would get the GitHub session or extension APIs |
| The worker serves `github:*` requests only to GitHub tabs and `prototype.html`, and only for HTTPS GitHub hosts (`src/github/background.ts`) | Any sender could read files with the user's session |
| `getRedirects` and `pip` are accepted only from extension pages | Page content scripts could act on other tabs |
| Reader Markdown goes through DOMPurify, and diagrams through Mermaid's strict mode | Repository content could inject script into github.com |
| Preference export drops `acr_*`, `closed_tabs`, `music_history` and keys containing `clip` (`src/ui/BrowserTools.tsx`) | A new secret or history key outside those patterns gets exported |

### State

The worker can be stopped at any time, so anything that must outlive it goes in storage.

| Area | Holds |
|---|---|
| `session` | Captures, capture errors, tab activity, redirect traces |
| `local` | Settings ([src/settings.ts](src/settings.ts)), per-host CSS and dark mode, closed tabs, clipper options, music credentials and history |
| `sync` | Reader, CI bottlenecks view and graph layout preferences |

- Tab activity and redirect traces are written through one queue in `src/browser/background.ts`. A second writer could overwrite newer state during an event burst.
- `github_reader` is both a boolean switch in `local` and the reader's preference object in `sync`.
- `src/github/entry.js` repeats the `github_*` defaults from `src/settings.ts`. Change both together.
- Tab cleanup starts off and never closes active, pinned, audible, excluded or last-in-window tabs. Incognito URLs never reach the closed-tab history.
- Editing a cookie keeps its store and partition, and saves the replacement before removing the old identity, so a failed save loses nothing.

### Build

- `dist/` is the extension. [scripts/build.ts](scripts/build.ts) bundles the TypeScript and entry points and copies `src/browser/*.js` as they are.
- The diagram output path is named in the reader's import, the manifest's `web_accessible_resources` and [scripts/check-build.ts](scripts/check-build.ts). Move all three together.
- The manifest allows Chrome 116, but the re-run menu is positioned with CSS anchor positioning, which needs Chrome 125 (its flip-up fallback, `position-try-fallbacks`, needs 128). Before 125 the menu isn't placed under its button.

### GitHub markup

The GitHub features read github.com's pages and DOM, not its API. A markup or wording change on GitHub can break a feature without any error, and jsdom fixtures will still pass. Check such changes on real GitHub.

## Key decisions

| Chosen | Rejected | Why |
|---|---|---|
| One extension | Three separate ones (GitHub Lightbox, SuperLevels, SnipSnapp) | [Fewer extensions](PRODUCT.md) |
| Keep the original JavaScript in `src/browser/`, write new logic in strict TypeScript | Rewriting it | The code is still useful, and a broad rewrite is avoided |
| Read CI data from GitHub's pages and submit its own re-run forms, using the user's session | Requiring a token | Works on private repos with no token or new permission ([#4](https://github.com/wezzcoetzee/wezzkit/pull/4), [#19](https://github.com/wezzcoetzee/wezzkit/pull/19)) |
| Run prototypes through an extension page and a sandbox page | A `srcdoc` iframe on GitHub | It would inherit GitHub's CSP, blocking inline and CDN scripts ([#18](https://github.com/wezzcoetzee/wezzkit/pull/18)) |
| Open the merge status panel by clicking GitHub's toggle | Setting `?panel=mergeStatus` | The query string doesn't reach GitHub's React state ([#11](https://github.com/wezzcoetzee/wezzkit/pull/11)) |
| A switch for each GitHub feature | One switch for all of them | One feature can be kept while another is dropped ([#15](https://github.com/wezzcoetzee/wezzkit/pull/15)) |
