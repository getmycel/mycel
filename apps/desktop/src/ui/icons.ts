// Mycel's icon set: small line icons on a 24 × 24 grid, the same paths as the
// web app's (`apps/web/src/components/ui/Icon.vue`), so both apps draw one
// family. `Icon.vue` shows them as SVG images tinted with a theme token.

/** Every icon by name: its SVG path, stroked. */
const PATHS = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  chevron: "M9 6l6 6-6 6",
  "chevron-left": "M15 6l-6 6 6 6",
  "chevron-down": "M6 9l6 6 6-6",
  close: "M6 6l12 12M18 6L6 18",
  code: "M9 7l-5 5 5 5M15 7l5 5-5 5",
  contents: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  dot: "M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z",
  file: "M7 3h7l5 5v13H7zM14 3v5h5M10 17h6",
  folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z",
  minus: "M5 12h14",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  open: "M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v1M3 18.5V6.5M3 18.5l3-7.5h16l-3 7.5A1.5 1.5 0 0 1 17.6 20H4.5A1.5 1.5 0 0 1 3 18.5z",
  page: "M7 3h7l5 5v13H7zM14 3v5h5",
  plus: "M12 5v14M5 12h14",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20",
  refresh: "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5",
  settings:
    "M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5M5.3 5.3l2.5 2.5M16.2 16.2l2.5 2.5M5.3 18.7l2.5-2.5M16.2 7.8l2.5-2.5",
  sidebar: "M4 5h16v14H4zM9.5 5v14",
  split: "M3 5h7.5v14H3zM13.5 5H21v14h-7.5z",
  star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
  "star-filled": "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
  template: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h5",
  warning: "M12 4l9 16H3zM12 10v4.5M12 17.5h.01",
  workspace: "M12 3.5l8.5 4.25L12 12 3.5 7.75zM3.5 12.25L12 16.5l8.5-4.25M3.5 16.5L12 20.75l8.5-4.25",
  // The block editor's (format bubble, link bubble, block handle).
  bold: "M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z",
  italic: "M10 5h8M6 19h8M14 5l-4 14",
  underline: "M7 4v7a5 5 0 0 0 10 0V4M5 20h14",
  strike: "M5 12h14M16 7.5A4 3.5 0 0 0 12 5h-.5A3.5 3 0 0 0 8 8c0 1.6 1.2 2.6 3 3M8 16.5A4 3.5 0 0 0 12 19h.5a3.5 3 0 0 0 3.5-3c0-.9-.3-1.6-.9-2.1",
  highlight: "M9 15l-3 3h4l1.5-1.5M9 15l6.5-9.5 4 3L13 18zM4 21h16",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  unlink: "M15.7 13.3l3-3a4 4 0 0 0-5.7-5.7l-1 1M8.3 10.7l-3 3a4 4 0 0 0 5.7 5.7l1-1M4 4l16 16",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  palette: "M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.5-1-2.6 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3zM7.5 11h.01M10 7h.01M14.5 7h.01",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
} as const;

export type IconName = keyof typeof PATHS;

/** Icons drawn filled (the shape is the state), the others stroked. */
const FILLED: ReadonlySet<IconName> = new Set(["star-filled", "dot"]);
/** Dots read as dots only with a heavier stroke. */
const HEAVY: ReadonlySet<IconName> = new Set(["more", "contents", "grip"]);

/**
 * The icon as an SVG `data:` URI, drawn in black: `Icon.vue` tints it with a
 * theme token, so one image serves every theme.
 */
export function iconUri(name: IconName): string {
  const fill = FILLED.has(name) ? "black" : "none";
  const width = HEAVY.has(name) ? 3 : 1.7;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="${fill}" ` +
    `stroke="black" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${PATHS[name]}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** Every icon's name, for the gallery. */
export const ICON_NAMES = Object.keys(PATHS) as IconName[];
