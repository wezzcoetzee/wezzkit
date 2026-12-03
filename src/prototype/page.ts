// prototype.html: fetches a prototype from GitHub with the user's session and hands it
// to the sandboxed prototype-frame.html. Runs framed in the GitHub preview dialog, or
// on its own in a tab, where it shows its own top bar.

import dialogCss from "../github/dialog.css" with { type: "text" };

const RAW_FILE = /^\/[^/]+\/[^/]+\/raw\//;

const params = new URLSearchParams(location.search);
const title = params.get("title") ?? "Prototype";
const raw = params.get("raw") ?? "";

document.title = title;
const style = document.createElement("style");
style.textContent = dialogCss;
document.head.append(style);

const embedded = window.top !== window;
const top = document.querySelector<HTMLElement>(".top");
if (top) {
  top.hidden = embedded;
  top.querySelector(".title")!.textContent = title;
  top
    .querySelector(".action")
    ?.addEventListener("click", () => location.reload());
}
document.addEventListener("keydown", (event) => {
  if (event.key === "r" && !embedded && !event.ctrlKey && !event.metaKey)
    location.reload();
});

async function fetchPrototype(): Promise<string> {
  const url = new URL(raw);
  if (url.origin !== "https://github.com" || !RAW_FILE.test(url.pathname))
    throw new Error("Not a GitHub file");
  const response: { text?: unknown; error?: unknown } | undefined =
    await chrome.runtime.sendMessage({ type: "github:text", url: url.href });
  if (typeof response?.text !== "string")
    throw new Error(String(response?.error ?? "Fetch failed"));
  return response.text;
}

function showError(error: unknown) {
  const message = document.createElement("p");
  message.className = "error";
  message.textContent = `Couldn't load ${title}: ${error instanceof Error ? error.message : error}`;
  document.body.append(message);
}

const html = fetchPrototype();
html.catch(showError);

// The sandboxed frame says when it's listening; listen before creating it so that
// can't be missed.
const frame = document.createElement("iframe");
frame.title = title;
window.addEventListener("message", (event) => {
  const data: unknown = event.data;
  if (
    event.source !== frame.contentWindow ||
    typeof data !== "object" ||
    data === null ||
    !("type" in data) ||
    data.type !== "wezzkit:prototype-ready"
  )
    return;
  // The sandbox has an opaque origin, so there's no narrower target to name.
  html.then((text) =>
    frame.contentWindow?.postMessage(
      { type: "wezzkit:prototype", html: text },
      "*",
    ),
  );
});
frame.src = "prototype-frame.html";
document.body.append(frame);
