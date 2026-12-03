// prototype-frame.html is a manifest sandbox page: an opaque origin with no extension
// APIs and no GitHub cookies, whose CSP allows inline and CDN scripts. It replaces
// itself with the prototype prototype.html sends it.

addEventListener("message", (event) => {
  const data: unknown = event.data;
  if (
    event.source !== parent ||
    typeof data !== "object" ||
    data === null ||
    !("type" in data) ||
    data.type !== "wezzkit:prototype" ||
    !("html" in data) ||
    typeof data.html !== "string"
  )
    return;
  document.open();
  document.write(data.html);
  document.close();
});

parent.postMessage({ type: "wezzkit:prototype-ready" }, "*");
