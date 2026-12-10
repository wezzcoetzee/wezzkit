// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { findRerunForms } from "./rerun.js";

/** @param {string} html */
const parse = (html) => new DOMParser().parseFromString(html, "text/html");

describe("findRerunForms", () => {
  it("classifies a run page's forms by their own or their dialog's text", () => {
    const doc = parse(`
      <dialog><h1>Re-run failed jobs</h1>
        <form method="post" action="/o/r/actions/runs/9/rerun_failed">
          <input type="hidden" name="authenticity_token" value="t">
          <button type="submit">Re-run jobs</button>
        </form>
      </dialog>
      <form method="post" action="/o/r/actions/runs/9/rerun">
        <button type="submit">Re-run all jobs</button>
      </form>
      <form method="post" action="/o/r/issues"><button>Re-run all jobs</button></form>
    `);
    const forms = findRerunForms(doc);
    expect(forms.failed?.getAttribute("action")).toBe(
      "/o/r/actions/runs/9/rerun_failed",
    );
    expect(forms.all?.getAttribute("action")).toBe("/o/r/actions/runs/9/rerun");
  });

  it("skips disabled and non-post forms", () => {
    const doc = parse(`
      <form method="post" action="/o/r/actions/runs/9/rerun_failed">
        <button type="submit" disabled>Re-run failed jobs</button>
      </form>
      <form method="get" action="/o/r/actions/runs/9/rerun">Re-run all jobs</form>
    `);
    expect(findRerunForms(doc)).toEqual({});
  });
});
