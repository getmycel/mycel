# The font store

Fonts that templates name but Typst doesn't ship. The engine asks for a family when a document
names it and no loaded font has it, and the app answers from the store. `scripts/fonts.sh` fills
`fonts/store/` (not in git); the desktop build (`build.rs`) bundles what is there, and
`MYCEL_REQUIRE_FONT_STORE=1` makes a missing store fail the build.

- `files.txt` lists the files, as paths under CTAN's `fonts/` (`https://mirrors.ctan.org/fonts/…`).
- `index.json` maps each family (lowercase, as Typst reports it) to its files, or to another
  family as an alias. It is copied into the store as is.

A new family is a line per file in `files.txt` and an entry in `index.json`; CI's font cache is
keyed on `files.txt`, so a change there fetches again.

## What's in it

All freely licensed, all from CTAN:

- TeX Gyre and TeX Gyre Math (GUST Font License).
- The free families Universe templates name most (a sweep on 2026-12-05): Source Sans 3 and Serif 4,
  Fira Sans, Mono and Math, IBM Plex Sans and Mono, Noto Sans and Serif, STIX Two, Libertinus
  Sans and Math, Inconsolata, Open Sans, Lato, EB Garamond and Font Awesome 7 Free's fonts
  (SIL OFL 1.1); Roboto (Apache 2.0); DejaVu Sans (the Bitstream Vera licence); New Computer
  Modern Sans and Mono (GUST Font License).
- Inter (SIL OFL), the face of Mycel's default template and the editor's document text.

Inconsolata's CTAN files name their family "Inconsolatazi4"; `inconsolata` is an alias.

## Aliases

Families templates name that Mycel can't ship (proprietary or system fonts) are drawn with a free
family the app has: one from this store, or one of Typst's default fonts (`libertinus serif`,
`new computer modern`, `dejavu sans mono`). The engine registers the stand-in's faces under the
alias, so the page renders without a missing-font warning; the preview and PDF then use the
stand-in, which is close in design and, for the TeX Gyre ones, in metrics. Keys are lowercase,
an alias never names a family the store has, and its target is a family in the store or a
default font.

There are no condensed aliases: Typst reads the Heros Cn files as family "TeX Gyre Heros"
(condensed width), so `tex gyre heros cn` names no family, and an alias copies a whole family,
which would usually draw regular-width Heros. Free monospaced families that aren't on CTAN
(JetBrains Mono, Fira Code, Cascadia, Source Code Pro) go to DejaVu Sans Mono, so they stay
monospaced.
