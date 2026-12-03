// @ts-check

import dialogCss from "./dialog.css" with { type: "text" };
import { closeOnBack } from "./history.js";
import css from "./prototype.css" with { type: "text" };

// Previews an HTML prototype from a PR or the file browser. The dialog only frames
// prototype.html, which fetches the file and renders it in the manifest's sandboxed
// page, so the prototype's scripts never run with GitHub's or the extension's access.

/** Device sizes for checking responsive layouts; fit fills the dialog. */
const WIDTHS = /** @type {const} */ ([
  { name: "phone", size: [390, 844] },
  { name: "tablet", size: [820, 1180] },
  { name: "desktop", size: [1440, 900] },
  { name: "fit" },
]);

/** @typedef {(typeof WIDTHS)[number]["name"]} Width */

/** @type {Width} */
let width = "phone";
let pageUrl = "";
let openCount = 0;

/** @type {ReturnType<typeof createViewer> | undefined} */
let viewer;

function getViewer() {
  // Turbo navigation can swap out <body>, taking the host with it.
  if (!viewer?.host.isConnected) viewer = createViewer();
  return viewer;
}

function createViewer() {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>${dialogCss}${css}</style>
    <dialog tabindex="-1">
      <header class="top">
        <span class="title"></span>
        <span class="summary"></span>
        <span class="seg cycle" role="group" aria-label="Width">
          ${WIDTHS.map(({ name }) => `<button type="button" data-width="${name}">${name} <kbd>w</kbd></button>`).join("")}
        </span>
        <button type="button" class="action tab" aria-label="Open in a new tab">tab ↗ <kbd>t</kbd></button>
        <button type="button" class="close" aria-label="Close"><kbd>esc</kbd></button>
      </header>
      <div class="stage">
        <iframe title="Prototype"></iframe>
      </div>
    </dialog>`;
  document.body.append(host);

  /** @param {string} selector */
  const find = (selector) =>
    /** @type {HTMLElement} */ (root.querySelector(selector));
  const parts = {
    host,
    root,
    dialog: /** @type {HTMLDialogElement} */ (find("dialog")),
    title: find(".title"),
    summary: find(".summary"),
    stage: find(".stage"),
    frame: /** @type {HTMLIFrameElement} */ (find("iframe")),
  };

  for (const option of root.querySelectorAll("[data-width]")) {
    if (!(option instanceof HTMLElement)) continue;
    option.addEventListener("click", () =>
      setWidth(/** @type {Width} */ (option.dataset.width)),
    );
  }
  find(".tab").addEventListener("click", openTab);
  find(".close").addEventListener("click", () => parts.dialog.close());
  // Stops the prototype's scripts and media once it's out of sight.
  parts.dialog.addEventListener("close", () => {
    parts.frame.src = "about:blank";
  });

  // Keys pressed inside the prototype stay with the prototype.
  parts.dialog.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "w") cycleWidth();
    else if (event.key === "t") openTab();
    else return;
    event.preventDefault();
  });

  new ResizeObserver(() => showSize()).observe(parts.frame);
  return parts;
}

/** @param {Width} next */
function setWidth(next) {
  width = next;
  const { stage, frame, root } = getViewer();
  const preset = WIDTHS.find((option) => option.name === width);
  const size = preset && "size" in preset ? preset.size : undefined;
  stage.dataset.width = width;
  frame.style.width = size ? `${size[0]}px` : "";
  frame.style.height = size ? `${size[1]}px` : "";
  for (const option of root.querySelectorAll("[data-width]")) {
    if (option instanceof HTMLElement)
      option.ariaPressed = String(option.dataset.width === width);
  }
}

function cycleWidth() {
  const index = WIDTHS.findIndex((option) => option.name === width);
  setWidth(WIDTHS[(index + 1) % WIDTHS.length].name);
}

/** The size the prototype really gets, which is smaller than a preset on a narrow window. */
function showSize() {
  const { frame, summary } = getViewer();
  if (pageUrl)
    summary.textContent = `${frame.clientWidth} × ${frame.clientHeight}`;
}

function openTab() {
  if (pageUrl) window.open(pageUrl, "_blank", "noopener");
}

/**
 * @param {{ title: string, locate: () => Promise<{ raw: string }> }} source
 */
export async function openPrototype(source) {
  const parts = getViewer();
  const opened = ++openCount;
  pageUrl = "";
  parts.title.textContent = source.title;
  parts.summary.textContent = "Loading…";
  setWidth(width);
  parts.dialog.showModal();
  closeOnBack(parts.dialog);
  parts.dialog.focus();

  try {
    const { raw } = await source.locate();
    if (opened !== openCount) return;
    const url = new URL(chrome.runtime.getURL("prototype.html"));
    url.search = new URLSearchParams({
      title: source.title,
      raw: new URL(raw, location.origin).href,
    }).toString();
    pageUrl = url.href;
    parts.frame.src = pageUrl;
    showSize();
  } catch (error) {
    if (opened !== openCount) return;
    parts.summary.textContent = `Couldn't load: ${error instanceof Error ? error.message : error}`;
  }
}
