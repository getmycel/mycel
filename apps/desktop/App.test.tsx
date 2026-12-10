import { expect, open, test } from "nsh/test";

// A desktop window: the document rail now has its editor to read from, and takes room beside it.
const DESKTOP = { platform: "linux", width: 1280, height: 820 } as const;

test("opens the sample page as blocks, with its compiled pages beside it", async () => {
  const app = await open("./App.tsx", DESKTOP);
  await app.waitFor("Welcome to Mycel");
  expect(app.shows("Writing")).toBe(true);
  // An atom shows its node view (the display math further down may be off screen now the rail lists headings).
  expect(app.shows("$a^2 + b^2 = c^2$")).toBe(true);
  // Typst ran in Rust: the preview shows the first page.
  await app.waitFor("id:page-1");
});

test("a math, Typst or call block shows what the page drew of it once the preview compiled", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("id:page-1");
  // The rendered blocks of the sample are further down the page.
  for (let i = 0; i < 12 && app.count("id:block-render") === 0; i++) await app.scroll("id:editor", 300);
  await app.waitUntil(() => app.count("id:block-render") > 0);
});
