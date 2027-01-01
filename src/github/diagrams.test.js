import { describe, expect, it } from "vitest";
import { renderDiagram } from "./diagrams.js";

describe("renderDiagram", () => {
  it("renders a diagram as inert SVG", async () => {
    const svg = await renderDiagram(
      'flowchart LR\n  A["<img src=x onerror=alert(1)>"] -->|<b>go</b>| B["<script>alert(2)</script>"]\n  click A "javascript:alert(3)"',
    );
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    const root = doc.documentElement;
    expect(root.nodeName).toBe("svg");
    expect(root.querySelectorAll("rect, path").length).toBeGreaterThan(0);
    expect(root.textContent).toContain("go");
    expect(root.querySelector("script, foreignObject, img, iframe")).toBeNull();
    for (const element of root.querySelectorAll("*")) {
      for (const { name, value } of element.attributes) {
        expect(name).not.toMatch(/^on/i);
        expect(value).not.toMatch(/javascript:/i);
      }
    }
  });
});
