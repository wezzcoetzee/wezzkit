// @ts-check

import { fetchDocument, loadPullRuns } from "./actions.js";

/** @typedef {"failed" | "all"} RerunKind */

/** Failed first: a dialog's text can mention both, and failed is the narrower match. */
const KINDS = /** @type {const} */ ([
  { kind: "failed", label: "Re-run failed jobs", text: /re-?run failed jobs/i },
  { kind: "all", label: "Re-run all jobs", text: /re-?run all jobs/i },
]);

/** GitHub's own re-run forms post back to the run they belong to. */
const RERUN_ACTION = /^\/[^/]+\/[^/]+\/actions\/runs\/\d+\//;

/**
 * The run page's own re-run forms, carrying their CSRF token. A form is classified by
 * its own text, or its dialog's when the form is just a confirm button. Forms GitHub
 * renders disabled, or doesn't render for readers without write access, aren't offered.
 * @param {ParentNode} doc a workflow run's summary page
 * @returns {Partial<Record<RerunKind, HTMLFormElement>>}
 */
export function findRerunForms(doc) {
  /** @type {Partial<Record<RerunKind, HTMLFormElement>>} */
  const found = {};
  for (const form of doc.querySelectorAll("form")) {
    const action = form.getAttribute("action") ?? "";
    if (
      form.getAttribute("method")?.toLowerCase() !== "post" ||
      !RERUN_ACTION.test(action) ||
      form.querySelector(
        "[type=submit][disabled], button:not([type])[disabled]",
      )
    )
      continue;
    const dialog = form.closest('dialog, details-dialog, [role="dialog"]');
    const match =
      KINDS.find(({ text }) => text.test(form.textContent ?? "")) ??
      KINDS.find(({ text }) => text.test(dialog?.textContent ?? ""));
    if (match) found[match.kind] ??= form;
  }
  return found;
}

/**
 * Every re-run form across the PR's Actions runs, grouped by kind.
 * @param {string} pull e.g. "/owner/repo/pull/12"
 */
async function loadRerunForms(pull) {
  const runs = [...(await loadPullRuns(pull)).keys()];
  const pages = await Promise.all(
    runs.map((href) => fetchDocument(href, { partial: false })),
  );
  const forms = pages.map(findRerunForms);
  return {
    failed: forms.flatMap(({ failed }) => (failed ? [failed] : [])),
    all: forms.flatMap(({ all }) => (all ? [all] : [])),
  };
}

/**
 * Posts each form as clicking it would: same origin, with the user's session.
 * @param {HTMLFormElement[]} forms
 * @returns {Promise<number>} how many GitHub accepted
 */
async function submit(forms) {
  const results = await Promise.allSettled(
    forms.map(async (form) => {
      const response = await fetch(
        /** @type {string} */ (form.getAttribute("action")),
        {
          method: "POST",
          body: new FormData(form),
        },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    }),
  );
  return results.filter(({ status }) => status === "fulfilled").length;
}

/** @param {number} count */
const runs = (count) => `${count} workflow run${count === 1 ? "" : "s"}`;

/**
 * GitHub's triangle-down octicon.
 * @returns {SVGSVGElement}
 */
function caret() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "currentColor");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute(
    "d",
    "m4.427 7.427 3.396 3.396a.25.25 0 0 0 .354 0l3.396-3.396A.25.25 0 0 0 11.396 7H4.604a.25.25 0 0 0-.177.427Z",
  );
  svg.append(path);
  return svg;
}

/**
 * The split half of the CI button: a menu that re-runs the PR's failed or all Actions
 * jobs. Opening it reads the run pages afresh, so the counts match what a click does.
 * @param {string} pull e.g. "/owner/repo/pull/12"
 */
export function createRerunMenu(pull) {
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "ghci-open ghci-more btn btn-sm";
  toggle.ariaLabel = "Re-run CI jobs";
  toggle.ariaHasPopup = "menu";
  toggle.ariaExpanded = "false";
  toggle.append(caret());

  const menu = document.createElement("div");
  menu.className = "ghci-menu";
  menu.role = "menu";
  menu.hidden = true;

  const items = KINDS.map(({ kind, label }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.role = "menuitem";
    button.dataset.kind = kind;
    const title = document.createElement("b");
    title.textContent = label;
    const note = document.createElement("small");
    button.append(title, note);
    menu.append(button);
    return { kind, button, note };
  });

  /** @type {Awaited<ReturnType<typeof loadRerunForms>> | undefined} */
  let forms;
  let opened = 0;

  /**
   * @param {string} text
   * @param {boolean} enabled
   */
  function setAll(text, enabled) {
    for (const { button, note } of items) {
      note.textContent = text;
      button.disabled = !enabled;
    }
  }

  async function open() {
    const generation = ++opened;
    forms = undefined;
    menu.hidden = false;
    toggle.ariaExpanded = "true";
    setAll("Checking the runs…", false);
    document.addEventListener("pointerdown", outside, true);
    try {
      const loaded = await loadRerunForms(pull);
      if (generation !== opened) return;
      forms = loaded;
      for (const { kind, button, note } of items) {
        const count = loaded[kind].length;
        note.textContent = count ? runs(count) : "Nothing to re-run";
        button.disabled = !count;
      }
    } catch {
      if (generation === opened) setAll("Couldn't read the runs", false);
    }
    if (generation === opened)
      items.find(({ button }) => !button.disabled)?.button.focus();
  }

  function close() {
    opened++;
    menu.hidden = true;
    toggle.ariaExpanded = "false";
    document.removeEventListener("pointerdown", outside, true);
  }

  /** @param {Event} event */
  function outside(event) {
    if (!(event.target instanceof Node) || !wrap.contains(event.target))
      close();
  }

  toggle.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (menu.hidden) void open();
    else close();
  });

  for (const { kind, button, note } of items) {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const chosen = forms?.[kind];
      if (!chosen?.length) return;
      const generation = opened;
      setAll("", false);
      note.textContent = "Re-running…";
      const accepted = await submit(chosen);
      if (generation !== opened) return;
      note.textContent =
        accepted === chosen.length
          ? `Queued ${runs(accepted)}`
          : `GitHub refused ${chosen.length - accepted} of ${runs(chosen.length)}`;
    });
  }

  menu.addEventListener("keydown", (event) => {
    const enabled = items.filter(({ button }) => !button.disabled);
    const index = enabled.findIndex(
      ({ button }) => button === document.activeElement,
    );
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      enabled.at((index + step) % enabled.length)?.button.focus();
    }
  });

  const wrap = document.createElement("span");
  wrap.className = "ghci-rerun";
  wrap.append(toggle, menu);
  wrap.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || menu.hidden) return;
    event.stopPropagation();
    close();
    toggle.focus();
  });
  return wrap;
}
