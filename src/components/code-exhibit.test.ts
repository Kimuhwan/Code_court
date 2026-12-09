import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { tokenizeCode } from "./code-exhibit";

test("highlighting preserves source lines and renders HTML-looking evidence as text", () => {
  const lines = ["/* first", " */ class Checkout {", '  charge("<script>"); // 42', "", "}"];
  const renderedText = tokenizeCode(lines, "code", false).map(parts => renderToStaticMarkup(parts).replace(/<\/?span\b[^>]*>/g, ""));
  assert.deepEqual(renderedText, ["/* first", " */ class Checkout {", "  charge(&quot;&lt;script&gt;&quot;); // 42", "", "}"]);
});
