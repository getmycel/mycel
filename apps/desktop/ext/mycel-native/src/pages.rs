//! The preview's pages as PNG images, drawn in Rust by `typst-render`.
//!
//! The web app shows Typst's SVG pages; here an SVG page went through
//! `Image`, which looked soft and drew no SVG image nested in a page. A page
//! is drawn exactly as many pixels wide as it shows on the screen, so `Image`
//! never scales it (scaling down is what makes small text grainy), and it has
//! everything Typst draws.
//!
//! Each page is drawn once per key (`CompileOutput::page_keys`, a hash of
//! the page) and width, and kept while the document still has that page, so
//! typing on page 3 draws page 3 alone and the others keep their URIs (and
//! `Image` keeps showing them without loading them again).

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock, PoisonError};

use base64::Engine as _;
use typst_layout::PagedDocument;

/// The narrowest and widest a page is drawn, in pixels: below this nothing
/// is readable, above it a page costs too much time and memory.
const WIDTHS: (u32, u32) = (100, 6000);

/// A page's PNG as a `data:` URI, by page key and width in pixels.
type Drawn = HashMap<(String, u32), String>;

/// What each engine's pages were drawn as.
fn drawn() -> &'static Mutex<HashMap<u32, Drawn>> {
    static DRAWN: OnceLock<Mutex<HashMap<u32, Drawn>>> = OnceLock::new();
    DRAWN.get_or_init(Default::default)
}

/// Lets go of what engine `engine_id`'s pages were drawn as (it closed).
pub(crate) fn forget(engine_id: u32) {
    drawn()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(&engine_id);
}

/// The pages of `document` (with their `keys`) as PNG `data:` URIs, each
/// `width` pixels wide, drawing only those engine `engine_id` didn't draw at
/// that width already.
pub(crate) fn draw(
    engine_id: u32,
    document: &PagedDocument,
    keys: &[String],
    width: u32,
) -> Result<Vec<String>, String> {
    let width = width.clamp(WIDTHS.0, WIDTHS.1);
    let mut all = drawn().lock().unwrap_or_else(PoisonError::into_inner);
    let before = all.remove(&engine_id).unwrap_or_default();
    let mut now = Drawn::new();
    let mut pages = Vec::with_capacity(keys.len());
    for (page, key) in document.pages().iter().zip(keys) {
        let id = (key.clone(), width);
        let uri = match before.get(&id).or_else(|| now.get(&id)) {
            Some(uri) => uri.clone(),
            None => format!(
                "data:image/png;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(png(page, width)?)
            ),
        };
        now.insert(id, uri.clone());
        pages.push(uri);
    }
    // Only the document's pages stay: an old page's image is never asked again.
    all.insert(engine_id, now);
    Ok(pages)
}

/// `page` as a PNG `width` pixels wide, whatever its paper's size: pages of
/// other sizes show as wide, as the preview's column lays them out.
pub(crate) fn png(page: &typst_layout::Page, width: u32) -> Result<Vec<u8>, String> {
    let points = page.frame.width().to_pt().max(1.0);
    let opts = typst_render::RenderOptions {
        pixel_per_pt: typst_utils::Scalar::new(f64::from(width) / points),
        ..Default::default()
    };
    typst_render::render(page, &opts)
        .encode_png()
        .map_err(|e| format!("a page couldn't be drawn: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use mycel_world::Engine;

    /// The page keys of `source` compiled in `engine`.
    fn compile(engine: &mut Engine, source: &str) -> Vec<String> {
        engine.world.set_main(source);
        let output = engine.compile();
        assert!(output.ok, "{:?}", output.diagnostics);
        output.page_keys
    }

    /// The width of the PNG in `uri`, from its header.
    fn png_width(uri: &str) -> u32 {
        let png = base64::engine::general_purpose::STANDARD
            .decode(uri.strip_prefix("data:image/png;base64,").unwrap())
            .unwrap();
        u32::from_be_bytes(png[16..20].try_into().unwrap())
    }

    #[test]
    fn a_page_is_drawn_as_wide_as_asked_once_while_it_stays() {
        let mut engine = Engine::new();
        engine.set_reuse_pages(true);
        let keys = compile(
            &mut engine,
            "#set page(width: 200pt, height: 100pt)\nOne\n#pagebreak()\nTwo",
        );
        let first = draw(9001, engine.document().unwrap(), &keys, 300).unwrap();
        assert_eq!(first.len(), 2);
        assert_eq!(png_width(&first[0]), 300);

        // Page two changes: page one keeps its image.
        let keys = compile(
            &mut engine,
            "#set page(width: 200pt, height: 100pt)\nOne\n#pagebreak()\nTwo, changed",
        );
        let second = draw(9001, engine.document().unwrap(), &keys, 300).unwrap();
        assert_eq!(second[0], first[0]);
        assert_ne!(second[1], first[1]);

        // Another width draws again.
        let wider = draw(9001, engine.document().unwrap(), &keys, 600).unwrap();
        assert_eq!(png_width(&wider[0]), 600);
    }
}
