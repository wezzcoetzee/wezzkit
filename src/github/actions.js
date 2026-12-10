// @ts-check

/**
 * A workflow run's summary page, including a re-run attempt.
 * GitHub uses the same URL for other summaries, so the graph's presence is what's checked.
 */
export const RUN =
  /^\/[^/]+\/[^/]+\/actions\/runs\/\d+(?:\/attempts\/\d+)?\/?$/;

/**
 * Same-origin, so unlike the reader's raw files these don't need the background worker.
 * GitHub's partials only answer requests marked as its own, and its full pages 404
 * when they are.
 * @param {string} url
 * @param {{ partial: boolean }} [options]
 */
export async function fetchDocument(url, { partial } = { partial: true }) {
  const response = await fetch(
    url,
    partial ? { headers: { "X-Requested-With": "XMLHttpRequest" } } : {},
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return new DOMParser().parseFromString(await response.text(), "text/html");
}

/**
 * The workflow runs a PR's checks tab lists for its head commit, by name. Checks from
 * apps other than Actions have no run page, so they're left out.
 * @param {string} pull e.g. "/owner/repo/pull/12"
 */
export async function loadPullRuns(pull) {
  const doc = await fetchDocument(`${pull}/checks`, { partial: false });
  /** @type {Map<string, string>} */
  const runs = new Map();
  for (const link of doc.querySelectorAll('a[href*="/actions/runs/"]')) {
    const href = link.getAttribute("href") ?? "";
    if (RUN.test(href))
      runs.set(href, link.querySelector("span")?.textContent?.trim() || href);
  }
  return runs;
}
