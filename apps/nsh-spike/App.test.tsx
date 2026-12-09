import { expect, open, test } from "nsh/test";

test("opens the sample page as blocks, with its compiled pages beside it", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("Welcome to Mycel");
  expect(app.shows("Writing")).toBe(true);
  // An atom shows its node view (the display math further down may be off screen now the rail lists headings).
  expect(app.shows("$a^2 + b^2 = c^2$")).toBe(true);
  // Typst ran in Rust: the preview shows the first page.
  await app.waitFor("id:page-1");
});
