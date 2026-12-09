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

use base64::Engine as _;
use nsh_core::prelude::*;
use resvg::{tiny_skia, usvg};

/// The narrowest and widest a page is drawn, in pixels (as `pages.rs`).
const WIDTHS: (u32, u32) = (100, 6000);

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
    /// The page as a PNG `data:` URI.
    pub image: String,
}

/// Where blocks are, and pages to crop them from.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct EditorRegions {
    /// Per range, as `regions` gives them.
    pub rects: Vec<Vec<PageRect>>,
    /// Pages to crop from instead of the preview's.
    pub pages: Vec<PageImage>,
    /// The widest drawn area of the pages; absent when nothing is drawn.
    pub text_area: Option<TextArea>,
}

/// `found` with its pages drawn `width` pixels wide.
pub(crate) fn editor_regions(
    found: mycel_world::EditorRegions,
    width: u32,
) -> Result<EditorRegions, String> {
    Ok(EditorRegions {
        rects: rects(found.rects),
        pages: found
            .pages
            .into_iter()
            .map(|page| {
                Ok(PageImage {
                    page: u32::try_from(page.page).unwrap_or(u32::MAX),
                    image: svg_png(&page.svg, width)?.0,
                })
            })
            .collect::<Result<_, String>>()?,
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
    /// The page as a PNG `data:` URI.
    pub image: String,
    /// The page's size in points.
    pub size: crate::PageSize,
    /// The block's areas on this page (`page` is always 0).
    pub rects: Vec<PageRect>,
}

/// `pages` drawn `width` pixels wide.
pub(crate) fn snippet_pages(
    pages: Vec<mycel_world::SnippetPage>,
    width: u32,
) -> Result<Vec<SnippetPage>, String> {
    pages
        .into_iter()
        .map(|page| {
            let (image, size) = svg_png(&page.svg, width)?;
            Ok(SnippetPage {
                image,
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

/// Typst SVG page `svg` as a PNG `data:` URI `width` pixels wide, and its
/// size in points (its `viewBox`).
pub(crate) fn svg_png(svg: &str, width: u32) -> Result<(String, crate::PageSize), String> {
    let tree = usvg::Tree::from_str(svg, &usvg::Options::default())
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
    let png = pixmap
        .encode_png()
        .map_err(|e| format!("a page couldn't be drawn: {e}"))?;
    Ok((
        format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(png)
        ),
        view_box(svg).unwrap_or(crate::PageSize {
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

    #[test]
    fn a_typst_svg_page_should_be_drawn_as_wide_as_asked_with_its_text() {
        let mut engine = Engine::new();
        engine.world.add_font_files(crate::system_fonts());
        engine
            .world
            .set_main("#set page(width: 200pt, height: 100pt)\n#text(size: 30pt)[Hello]");
        let output = engine.compile();
        assert!(output.ok);
        let (uri, size) = svg_png(&output.pages[0], 400).unwrap();
        assert_eq!(png_size(&uri), (400, 200));
        assert_eq!((size.width, size.height), (200.0, 100.0));
        assert!(inked(&uri) > 100, "the text is drawn");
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
        let drawn = snippet_pages(pages, 300).unwrap();
        assert_eq!(drawn.len(), 1);
        assert_eq!(png_size(&drawn[0].image).0, 300);
        assert_eq!(drawn[0].size.width, 200.0);
        assert!(!drawn[0].rects.is_empty());
        assert!(inked(&drawn[0].image) > 0);
    }
}
