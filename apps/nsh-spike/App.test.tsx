import { expect, open, test } from "nsh/test";

// A desktop window: the document rail now has its editor to read from, and takes room beside it.
const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const;

test("opens the sample page as blocks, with its compiled pages beside it", async () => {
  const app = await open("./App.tsx", DESKTOP);
  await app.waitFor("Welcome to Mycel");
  expect(app.shows("Writing")).toBe(true);
  expect(app.shows("$ sum_(i=1)^n i = (n (n + 1)) / 2 $")).toBe(true);
  // Typst ran in Rust: the preview shows the first page.
  await app.waitFor("id:page-1");
});
