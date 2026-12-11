//! Where blocks landed on the pages, and pages to crop them from: the Tauri
//! app's `engine_regions`, `engine_editor_regions`, `engine_layout_regions`,
//! `engine_render_snippet` and `engine_texts`, with pages as PNG `data:`
//! URIs where main has SVG.
//!
//! `mycel-world` gives those pages as SVG (the plain pages without the boxes
//! around cropped blocks, the one-column layout, a snippet's pages), and the
//! frames behind them are its own. They are drawn here with resvg, the
//! renderer `typst-render` uses for SVG images: Typst's SVG has its glyphs
//! as paths and its images inline, so it needs no fonts of its own.
//!
//! Crops are drawn apart from the preview's pages, without the paper when it
//! is plain white, as main's `withoutWhitePaper` (`apps/web/src/utils/
//! pageSvg.ts`): a crop is ink over the editor's own background. In a dark
//! theme that ink is recoloured as main's `--render-filter` does
//! (`invert(1) hue-rotate(180deg)`), so it reads light. A page with paper of
//! its own (a template's colour, or none at all) is drawn as it is, in
//! either theme: main's `data-opaque`.

use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock, PoisonError};

use base64::Engine as _;
use nsh_core::prelude::*;
use resvg::{tiny_skia, usvg};
use typst_layout::{Page, PagedDocument};
use typst_library::foundations::Smart;
use typst_library::visualize::Paint;

/// The narrowest and widest a page is drawn, in pixels (as `pages.rs`).
const WIDTHS: (u32, u32) = (100, 6000);

/// What a page is drawn on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Paper {
    /// Plain white, which crops leave out: their ink lies over the editor's
    /// background, recoloured in a dark theme.
    White,
    /// A colour, a gradient or a tiling of the template's own, or nothing at
    /// all: drawn as it is, never recoloured (main's `data-opaque`).
    Own,
}

impl Paper {
    /// Whether a crop on this paper is shown as it is drawn.
    pub(crate) fn opaque(self) -> bool {
        self == Self::Own
    }
}

/// The paper of a Typst page SVG and the SVG without it when it is white,
/// exactly as main's `withoutWhitePaper` decides: white only when the first
/// element after the opening `<svg …>` is Typst's paper path filled
/// `#ffffff` (`<path fill="#ffffff" fill-rule="nonzero" d="M 0 0v Hh Wv -HZ "/>`).
pub(crate) fn svg_paper(svg: &str) -> (Cow<'_, str>, Paper) {
    match white_paper_at(svg) {
        Some((start, end)) => (
            Cow::Owned(format!("{}{}", &svg[..start], &svg[end..])),
            Paper::White,
        ),
        None => (Cow::Borrowed(svg), Paper::Own),
    }
}

/// Where the white paper path of `svg` starts and ends, when it is the
/// first element (main's `WHITE_PAPER` pattern).
fn white_paper_at(svg: &str) -> Option<(usize, usize)> {
    const OPEN: &str = "<path fill=\"#ffffff\" fill-rule=\"nonzero\" d=\"M 0 0v ";
    if !svg.starts_with("<svg") {
        return None;
    }
    let start = svg.find('>')? + 1;
    let rest = svg[start..].strip_prefix(OPEN)?;
    let rest = number(rest)?.strip_prefix("h ")?;
    let rest = number(rest)?.strip_prefix("v -")?;
    let rest = number(rest)?.strip_prefix("Z \"/>")?;
    Some((start, svg.len() - rest.len()))
}

/// `s` after the run of digits, dots, `e` and `-` it starts with (at least one).
fn number(s: &str) -> Option<&str> {
    let end = s
        .find(|c: char| !(c.is_ascii_digit() || matches!(c, '.' | 'e' | '-')))
        .unwrap_or(s.len());
    (end > 0).then(|| &s[end..])
}

/// The paper of a laid-out page, decided as `svg_paper` decides it for the
/// page's SVG: Typst draws `fill_or_white()` as the paper path, `#ffffff`
/// for the default and for any solid white.
pub(crate) fn page_paper(page: &Page) -> Paper {
    match page.fill_or_white() {
        Some(Paint::Solid(color)) if color.to_hex() == "#ffffff" => Paper::White,
        _ => Paper::Own,
    }
}

/// Recolours premultiplied RGBA pixels as CSS's `invert(1) hue-rotate(180deg)`
/// does, alpha kept: black ink turns white, a colour keeps roughly its hue
/// (main's `--render-filter` in a dark theme). Both steps are linear, so they
/// apply to premultiplied channels as they are, clamped to the pixel's alpha.
pub(crate) fn invert_ink(rgba: &mut [u8]) {
    // The CSS Filter Effects `hue-rotate` matrix at 180° (cos −1, sin 0).
    const HUE_180: [[f32; 3]; 3] = [
        [-0.574, 1.430, 0.144],
        [0.426, 0.430, 0.144],
        [0.426, 1.430, -0.856],
    ];
    for pixel in rgba.as_chunks_mut::<4>().0 {
        let alpha = pixel[3];
        if alpha == 0 {
            continue;
        }
        let inverted = [
            f32::from(alpha.saturating_sub(pixel[0])),
            f32::from(alpha.saturating_sub(pixel[1])),
            f32::from(alpha.saturating_sub(pixel[2])),
        ];
        for (channel, row) in pixel.iter_mut().zip(HUE_180) {
            let value = row[0] * inverted[0] + row[1] * inverted[1] + row[2] * inverted[2];
            *channel = value.round().clamp(0.0, f32::from(alpha)) as u8;
        }
    }
}

/// A page drawn for crops: its PNG `data:` URI and whether it is opaque.
#[derive(Debug, Clone, PartialEq)]
struct Drawn {
    image: String,
    opaque: bool,
}

/// What a set of crop pages was drawn for, each kept apart so one doesn't
/// push the other's pages out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum Purpose {
    /// `editor_regions`: the compiled document's pages.
    Regions,
    /// `layout_regions`: the document laid out again in one column.
    Layout,
}

/// A drawn page by what it was drawn from (a hash of the page or its SVG),
/// its width in pixels and whether it was drawn for a dark theme.
type DrawnPages = HashMap<(u128, u32, bool), Drawn>;

/// The pages last drawn for each engine and purpose: typing redraws only the
/// pages that changed, and a page keeps its URI (and `Image` its picture).
fn drawn() -> &'static Mutex<HashMap<(u32, Purpose), DrawnPages>> {
    static DRAWN: OnceLock<Mutex<HashMap<(u32, Purpose), DrawnPages>>> = OnceLock::new();
    DRAWN.get_or_init(Default::default)
}

/// Lets go of the crop pages drawn for engine `engine_id` (it closed).
pub(crate) fn forget(engine_id: u32) {
    drawn()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .retain(|(engine, _), _| *engine != engine_id);
}

/// A PNG `data:` URI of `png`.
fn data_uri(png: &[u8]) -> String {
    format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(png)
    )
}

/// Laid-out page `page` drawn `width` pixels wide for crops: without its
/// paper when that is white, the ink then recoloured when `dark`.
fn draw_page(page: &Page, width: u32, dark: bool) -> Result<Drawn, String> {
    let paper = page_paper(page);
    let mut page = Cow::Borrowed(page);
    if paper == Paper::White {
        page.to_mut().fill = Smart::Custom(None);
    }
    let points = page.frame.width().to_pt().max(1.0);
    let opts = typst_render::RenderOptions {
        pixel_per_pt: typst_utils::Scalar::new(f64::from(width) / points),
        ..Default::default()
    };
    let mut pixmap = typst_render::render(&page, &opts);
    if paper == Paper::White && dark {
        invert_ink(pixmap.data_mut());
    }
    let png = pixmap
        .encode_png()
        .map_err(|e| format!("a page couldn't be drawn: {e}"))?;
    Ok(Drawn {
        image: data_uri(&png),
        opaque: paper.opaque(),
    })
}

/// A rectangle on a page, in points from its top left.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PageRect {
    /// Zero-based page.
    pub page: u32,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// The block filled this whole page (a template's cover or title page).
    pub whole: bool,
    /// The page has several text columns and this is the block's own column.
    pub column: bool,
}

impl From<mycel_world::PageRect> for PageRect {
    fn from(rect: mycel_world::PageRect) -> Self {
        Self {
            page: u32::try_from(rect.page).unwrap_or(u32::MAX),
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            whole: rect.whole,
            column: rect.column,
        }
    }
}

/// Rectangles per range.
pub(crate) fn rects(found: Vec<Vec<mycel_world::PageRect>>) -> Vec<Vec<PageRect>> {
    found
        .into_iter()
        .map(|rects| rects.into_iter().map(PageRect::from).collect())
        .collect()
}

/// Where a document's text sits on its widest page, in points.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct TextArea {
    pub page_width: f64,
    /// From the page's left edge to the text.
    pub left: f64,
    /// From the text to the page's right edge.
    pub right: f64,
}

/// A page drawn for cropping blocks from.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PageImage {
    /// Zero-based page.
    pub page: u32,
    /// The page as a PNG `data:` URI: ink alone when its paper is white.
    pub image: String,
    /// The page keeps paper of its own and is drawn as it is (main's
    /// `data-opaque`); otherwise it is ink alone, recoloured in a dark theme.
    pub opaque: bool,
    /// The page's size in points. Every page is drawn as wide, so a page of
    /// another width than the rest (a template's appendix that a layout's
    /// set rule doesn't reach) is told by this, not by its image.
    pub size: crate::PageSize,
}

/// Where blocks are, and pages to crop them from.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct EditorRegions {
    /// Per range, as `regions` gives them.
    pub rects: Vec<Vec<PageRect>>,
    /// Every page a rectangle is on, drawn for crops (never the preview's
    /// own images, which keep their paper).
    pub pages: Vec<PageImage>,
    /// The widest drawn area of the pages; absent when nothing is drawn.
    pub text_area: Option<TextArea>,
}

/// `found` with its pages drawn `width` pixels wide for crops, for a dark
/// theme when `dark`: the pages it holds, and the pages of `document` its
/// rectangles are on that it doesn't hold. Pages `slot` (an engine and what
/// they are for) drew before at that width and theme are not drawn again.
///
/// # Errors
///
/// When a page can't be read or drawn.
pub(crate) fn editor_regions(
    found: mycel_world::EditorRegions,
    document: Option<&PagedDocument>,
    width: u32,
    dark: bool,
    slot: (u32, Purpose),
) -> Result<EditorRegions, String> {
    let width = width.clamp(WIDTHS.0, WIDTHS.1);
    let mut missing: Vec<usize> = found.rects.iter().flatten().map(|rect| rect.page).collect();
    missing.retain(|page| !found.pages.iter().any(|plain| plain.page == *page));
    missing.sort_unstable();
    missing.dedup();
    let before = drawn()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(&slot)
        .unwrap_or_default();
    let mut now = DrawnPages::new();
    let mut reuse = |key: u128, draw: &dyn Fn() -> Result<Drawn, String>| -> Result<Drawn, String> {
        let id = (key, width, dark);
        let drawn = match before.get(&id).or_else(|| now.get(&id)) {
            Some(drawn) => drawn.clone(),
            None => draw()?,
        };
        now.insert(id, drawn.clone());
        Ok(drawn)
    };
    let mut pages = Vec::with_capacity(found.pages.len() + missing.len());
    for plain in &found.pages {
        let drawn = reuse(typst_utils::hash128(&plain.svg), &|| {
            draw_svg(&plain.svg, width, dark).map(|(drawn, _)| drawn)
        })?;
        // A layout's pages come without their document: the size is the SVG's.
        let size = view_box(&plain.svg).unwrap_or_default();
        pages.push((plain.page, drawn, size));
    }
    for number in missing {
        let Some(page) = document.and_then(|document| document.pages().get(number)) else {
            continue;
        };
        let drawn = reuse(typst_utils::hash128(page), &|| draw_page(page, width, dark))?;
        let size = crate::PageSize {
            width: page.frame.width().to_pt(),
            height: page.frame.height().to_pt(),
        };
        pages.push((number, drawn, size));
    }
    pages.sort_by_key(|(number, _, _)| *number);
    // Only the pages drawn now stay: the next call's pages are mostly these.
    drawn()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(slot, now);
    Ok(EditorRegions {
        rects: rects(found.rects),
        pages: pages
            .into_iter()
            .map(|(number, drawn, size)| PageImage {
                page: u32::try_from(number).unwrap_or(u32::MAX),
                image: drawn.image,
                opaque: drawn.opaque,
                size,
            })
            .collect(),
        text_area: found.text_area.map(|area| TextArea {
            page_width: area.page_width,
            left: area.left,
            right: area.right,
        }),
    })
}

/// A page of a block rendered on its own.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct SnippetPage {
    /// The page as a PNG `data:` URI: ink alone when its paper is white.
    pub image: String,
    /// The page keeps paper of its own and is drawn as it is (`PageImage::opaque`).
    pub opaque: bool,
    /// The page's size in points.
    pub size: crate::PageSize,
    /// The block's areas on this page (`page` is always 0).
    pub rects: Vec<PageRect>,
}

/// `pages` drawn `width` pixels wide for crops, for a dark theme when `dark`.
///
/// # Errors
///
/// When a page can't be read or drawn.
pub(crate) fn snippet_pages(
    pages: Vec<mycel_world::SnippetPage>,
    width: u32,
    dark: bool,
) -> Result<Vec<SnippetPage>, String> {
    pages
        .into_iter()
        .map(|page| {
            let (drawn, size) = draw_svg(&page.svg, width, dark)?;
            Ok(SnippetPage {
                image: drawn.image,
                opaque: drawn.opaque,
                size,
                rects: page.rects.into_iter().map(PageRect::from).collect(),
            })
        })
        .collect()
}

/// How a run of text is set.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct TextStyle {
    pub family: String,
    /// Points.
    pub size: f64,
    /// 100–900.
    pub weight: u32,
    pub italic: bool,
    /// `#rrggbb`, when the fill is a solid colour.
    pub color: Option<String>,
}

/// The text a source range produced, and the style of its longest run.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct RangeText {
    pub text: String,
    pub style: Option<TextStyle>,
}

impl From<mycel_world::RangeText> for RangeText {
    fn from(found: mycel_world::RangeText) -> Self {
        Self {
            text: found.text,
            style: found.style.map(|style| TextStyle {
                family: style.family,
                size: style.size,
                weight: u32::from(style.weight),
                italic: style.italic,
                color: style.color,
            }),
        }
    }
}

/// Typst SVG page `svg` drawn for crops `width` pixels wide (without its
/// paper when that is white, the ink then recoloured when `dark`), and its
/// size in points (its `viewBox`).
fn draw_svg(svg: &str, width: u32, dark: bool) -> Result<(Drawn, crate::PageSize), String> {
    let (svg, paper) = svg_paper(svg);
    let tree = usvg::Tree::from_str(&svg, &usvg::Options::default())
        .map_err(|e| format!("a page couldn't be read: {e}"))?;
    let size = tree.size();
    let width = width.clamp(WIDTHS.0, WIDTHS.1);
    let scale = width as f32 / size.width().max(1.0);
    let height = (size.height() * scale).ceil().max(1.0) as u32;
    let mut pixmap = tiny_skia::Pixmap::new(width, height)
        .ok_or_else(|| format!("a page of {width}×{height} pixels can't be drawn"))?;
    resvg::render(
        &tree,
        tiny_skia::Transform::from_scale(scale, scale),
        &mut pixmap.as_mut(),
    );
    if paper == Paper::White && dark {
        invert_ink(pixmap.data_mut());
    }
    let png = pixmap
        .encode_png()
        .map_err(|e| format!("a page couldn't be drawn: {e}"))?;
    Ok((
        Drawn {
            image: data_uri(&png),
            opaque: paper.opaque(),
        },
        view_box(&svg).unwrap_or(crate::PageSize {
            // usvg sizes in CSS pixels; Typst gives `width="…pt"`.
            width: f64::from(size.width()) * 0.75,
            height: f64::from(size.height()) * 0.75,
        }),
    ))
}

/// The width and height of `svg`'s `viewBox`: a Typst page's size in points.
fn view_box(svg: &str) -> Option<crate::PageSize> {
    let start = svg.find("viewBox=\"")? + "viewBox=\"".len();
    let end = start + svg[start..].find('"')?;
    let mut numbers = svg[start..end].split_whitespace().skip(2);
    Some(crate::PageSize {
        width: numbers.next()?.parse().ok()?,
        height: numbers.next()?.parse().ok()?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use mycel_world::Engine;

    /// The width and height of the PNG in `uri`, from its header.
    fn png_size(uri: &str) -> (u32, u32) {
        let png = base64::engine::general_purpose::STANDARD
            .decode(uri.strip_prefix("data:image/png;base64,").unwrap())
            .unwrap();
        (
            u32::from_be_bytes(png[16..20].try_into().unwrap()),
            u32::from_be_bytes(png[20..24].try_into().unwrap()),
        )
    }

    /// How many pixels of the PNG in `uri` aren't blank (fully transparent
    /// or white).
    fn inked(uri: &str) -> usize {
        let png = base64::engine::general_purpose::STANDARD
            .decode(uri.strip_prefix("data:image/png;base64,").unwrap())
            .unwrap();
        let pixmap = tiny_skia::Pixmap::decode_png(&png).unwrap();
        pixmap
            .pixels()
            .iter()
            .filter(|p| p.alpha() > 0 && (p.red() < 200 || p.green() < 200 || p.blue() < 200))
            .count()
    }

    /// The PNG in `uri`, decoded.
    fn pixmap(uri: &str) -> tiny_skia::Pixmap {
        let png = base64::engine::general_purpose::STANDARD
            .decode(uri.strip_prefix("data:image/png;base64,").unwrap())
            .unwrap();
        tiny_skia::Pixmap::decode_png(&png).unwrap()
    }

    /// The pixel at `x`, `y` of the PNG in `uri`, un-premultiplied.
    fn pixel(uri: &str, x: u32, y: u32) -> tiny_skia::ColorU8 {
        pixmap(uri).pixel(x, y).unwrap().demultiply()
    }

    /// Pixels of the PNG in `uri` that are mostly opaque and light (all
    /// channels at least 200), and those mostly opaque and dark.
    fn light_and_dark(uri: &str) -> (usize, usize) {
        let pixmap = pixmap(uri);
        let solid = || {
            pixmap
                .pixels()
                .iter()
                .filter(|p| p.alpha() > 200)
                .map(|p| p.demultiply())
        };
        (
            solid().filter(|c| c.red() >= 200 && c.green() >= 200 && c.blue() >= 200).count(),
            solid().filter(|c| c.red() < 60 && c.green() < 60 && c.blue() < 60).count(),
        )
    }

    /// An engine with `/doc.typ` holding `doc` under a 200 × 100 pt page with
    /// `page_setup` (`#set page(fill: …)`), compiled.
    fn compiled(page_setup: &str, doc: &str) -> (Engine, Vec<String>) {
        let mut engine = Engine::new();
        engine.world.add_font_files(crate::system_fonts());
        engine.world.set_file("/doc.typ", doc.as_bytes().to_vec()).unwrap();
        engine.world.set_main(&format!(
            "#set page(width: 200pt, height: 100pt, margin: 10pt)\n{page_setup}\n#include \"/doc.typ\"\n"
        ));
        let output = engine.compile();
        assert!(output.ok, "{:?}", output.diagnostics);
        (engine, output.pages)
    }

    /// The paper of the first page of `page_setup`, from its SVG and from the
    /// laid-out page.
    fn papers(page_setup: &str) -> (Paper, Paper) {
        let (engine, pages) = compiled(page_setup, "Text");
        let page = &engine.document().unwrap().pages()[0];
        (svg_paper(&pages[0]).1, page_paper(page))
    }

    #[test]
    fn a_default_page_should_have_white_paper_by_its_svg_and_by_its_fill() {
        assert_eq!(papers(""), (Paper::White, Paper::White));
    }

    #[test]
    fn a_page_set_white_should_have_white_paper() {
        assert_eq!(papers("#set page(fill: white)"), (Paper::White, Paper::White));
    }

    #[test]
    fn a_coloured_page_should_keep_its_own_paper() {
        assert_eq!(papers("#set page(fill: rgb(\"#fdf6e3\"))"), (Paper::Own, Paper::Own));
    }

    #[test]
    fn a_page_without_paper_should_count_as_its_own_as_main_has_it() {
        // Main finds no white paper path to drop, so it shows such a page as
        // it is (`data-opaque`); a white shape on it isn't paper.
        let paper = "#set page(fill: none)\n#place(rect(width: 100%, height: 100%, fill: white))";
        assert_eq!(papers(paper), (Paper::Own, Paper::Own));
    }

    #[test]
    fn svg_paper_should_drop_only_the_white_paper_path() {
        let (_, pages) = compiled("", "Text");
        let (stripped, _) = svg_paper(&pages[0]);
        assert!(pages[0].contains("<path fill=\"#ffffff\""));
        assert!(!stripped.contains("<path fill=\"#ffffff\""));
        assert_eq!(stripped.len() + white_paper_at(&pages[0]).map_or(0, |(a, b)| b - a), pages[0].len());
    }

    #[test]
    fn svg_paper_should_leave_a_white_shape_that_is_not_the_first_element() {
        let svg = "<svg viewBox=\"0 0 100 80\"><g></g><path fill=\"#ffffff\" fill-rule=\"nonzero\" d=\"M 0 0v 80h 100v -80Z \"/></svg>";
        assert_eq!(svg_paper(svg), (Cow::Borrowed(svg), Paper::Own));
    }

    #[test]
    fn invert_ink_should_turn_black_white_keep_red_reddish_and_alpha() {
        let mut pixels = [0, 0, 0, 255, 200, 0, 0, 255, 0, 0, 0, 128, 0, 0, 0, 0];
        invert_ink(&mut pixels);
        assert_eq!(&pixels[0..4], &[255, 255, 255, 255], "black ink turns white");
        let [r, g, b, a] = [pixels[4], pixels[5], pixels[6], pixels[7]];
        assert!(r > g && r > b && g > 100 && a == 255, "red stays a (lighter) red: {r} {g} {b}");
        assert_eq!(&pixels[8..12], &[128, 128, 128, 128], "half-covered black is half-covered white");
        assert_eq!(&pixels[12..16], &[0, 0, 0, 0], "nothing stays nothing");
    }

    /// `editor_regions` of `doc`'s math block on a page with `page_setup`,
    /// drawn for a dark theme when `dark`, by engine slot `id`.
    fn crop_page(id: u32, page_setup: &str, dark: bool) -> PageImage {
        let doc = "$ x^2 + y^2 $";
        let (engine, _) = compiled(page_setup, doc);
        let found = engine.editor_regions("/doc.typ", &[(0, doc.len())], 2.0);
        assert!(found.pages.is_empty(), "an ordinary page has no plain page of its own");
        let regions = editor_regions(found, engine.document(), 400, dark, (id, Purpose::Regions)).unwrap();
        forget(id);
        assert_eq!(regions.pages.len(), 1, "the page its rect is on is drawn for crops");
        regions.pages.into_iter().next().unwrap()
    }

    #[test]
    fn a_crop_of_a_white_page_should_be_dark_ink_alone_in_a_light_theme() {
        let page = crop_page(9101, "", false);
        assert!(!page.opaque);
        assert_eq!(pixel(&page.image, 0, 0).alpha(), 0, "no paper");
        let (light, dark) = light_and_dark(&page.image);
        assert!(dark > 20 && light == 0, "dark ink: {dark} dark, {light} light");
    }

    #[test]
    fn a_crop_of_a_white_page_should_be_light_ink_alone_in_a_dark_theme() {
        let page = crop_page(9102, "", true);
        assert!(!page.opaque);
        assert_eq!(pixel(&page.image, 0, 0).alpha(), 0, "no paper");
        let (light, dark) = light_and_dark(&page.image);
        assert!(light > 20 && dark == 0, "light ink: {light} light, {dark} dark");
    }

    #[test]
    fn a_crop_of_a_coloured_page_should_be_drawn_as_it_is_in_a_dark_theme() {
        let page = crop_page(9103, "#set page(fill: rgb(\"#fdf6e3\"))", true);
        assert!(page.opaque);
        let corner = pixel(&page.image, 0, 0);
        assert_eq!((corner.red(), corner.green(), corner.blue(), corner.alpha()), (0xfd, 0xf6, 0xe3, 255));
        let (_, dark) = light_and_dark(&page.image);
        assert!(dark > 20, "the ink stays dark");
    }

    #[test]
    fn a_page_of_another_width_should_keep_its_size_without_its_document() {
        let doc = "A\n#set page(width: 300pt)\nB";
        let (mut engine, _) = compiled("", "");
        let at = doc.len() - 1;
        let main = "#set page(width: 200pt, height: 100pt, margin: 10pt)\n#include \"/layout.typ\"\n";
        // As a layout is drawn: without the document, its pages as SVG.
        let found = engine.layout_regions(main, "/layout.typ", doc, &[(at, doc.len())], 2.0);
        let regions = editor_regions(found, None, 300, false, (9105, Purpose::Regions)).unwrap();
        forget(9105);
        let page = regions.pages.iter().find(|page| page.page == 1).expect("B's page");
        assert_eq!((page.size.width, page.size.height), (300.0, 100.0));
    }

    #[test]
    fn a_crop_page_should_keep_its_image_while_unchanged_and_differ_by_theme() {
        let doc = "$ x $";
        let (engine, _) = compiled("", doc);
        let draw = |dark| {
            let found = engine.editor_regions("/doc.typ", &[(0, doc.len())], 2.0);
            editor_regions(found, engine.document(), 300, dark, (9104, Purpose::Regions)).unwrap().pages
        };
        let first = draw(false);
        assert_eq!(draw(false), first);
        assert_ne!(draw(true)[0].image, first[0].image);
        forget(9104);
        assert!(drawn().lock().unwrap().keys().all(|(engine, _)| *engine != 9104));
    }

    #[test]
    fn a_typst_svg_page_should_be_drawn_as_wide_as_asked_with_its_text() {
        let mut engine = Engine::new();
        engine.world.add_font_files(crate::system_fonts());
        engine
            .world
            .set_main("#set page(width: 200pt, height: 100pt)\n#text(size: 30pt)[Hello]");
        let output = engine.compile();
        assert!(output.ok);
        let (drawn, size) = draw_svg(&output.pages[0], 400, false).unwrap();
        assert_eq!(png_size(&drawn.image), (400, 200));
        assert_eq!((size.width, size.height), (200.0, 100.0));
        assert!(inked(&drawn.image) > 100, "the text is drawn");
        assert_eq!(pixel(&drawn.image, 0, 0).alpha(), 0, "without its white paper");
    }

    #[test]
    fn a_snippet_should_come_back_as_png_pages_with_its_rects() {
        let mut engine = Engine::new();
        engine.world.add_font_files(crate::system_fonts());
        let source = "#set page(width: 200pt, height: auto, margin: 10pt)\n$ x^2 $";
        let start = source.find('$').unwrap();
        let pages = engine.render_snippet(
            "#include \"/snip.typ\"",
            "/snip.typ",
            source,
            (start, source.len()),
            0.0,
        );
        let drawn = snippet_pages(pages, 300, false).unwrap();
        assert_eq!(drawn.len(), 1);
        assert_eq!(png_size(&drawn[0].image).0, 300);
        assert_eq!(drawn[0].size.width, 200.0);
        assert!(!drawn[0].rects.is_empty());
        assert!(inked(&drawn[0].image) > 0);
    }
}
