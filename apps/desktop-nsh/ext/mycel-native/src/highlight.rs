//! Typst source as highlighted tokens, by Typst's own highlighter: what the
//! Tauri app's `engine_highlight` gives as HTML (`highlight_html`), as spans
//! here, since NSH draws no HTML.
//!
//! `highlight_html` nests a span per tagged node; a token here is a run of
//! leaves with the same innermost tag, which is what the nested spans look
//! like on screen (an inner class wins over the outer one). Offsets are in
//! UTF-16 code units, as TS strings count them.

use nsh_core::prelude::*;
use typst_syntax::{LinkedNode, Tag};

/// A highlighted run of Typst source.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct HighlightToken {
    /// Where it starts, in UTF-16 code units of the source.
    pub start: u32,
    /// Where it ends (exclusive), in UTF-16 code units of the source.
    pub end: u32,
    /// Typst's highlighting tag as its CSS class without `typ-` (`key`,
    /// `str`, `func`, `math-delim`, `heading`, …).
    pub tag: String,
}

/// The tokens of `source` (`math`: the inside of an equation), in order,
/// none overlapping; untagged text has none.
pub(crate) fn tokens(source: &str, math: bool) -> Vec<HighlightToken> {
    let root = if math {
        typst_syntax::parse_math(source)
    } else {
        typst_syntax::parse(source)
    };
    let mut out = Vec::new();
    let mut at = 0_u32;
    walk(&LinkedNode::new(&root), None, &mut at, &mut out);
    out
}

fn walk(node: &LinkedNode, inherited: Option<Tag>, at: &mut u32, out: &mut Vec<HighlightToken>) {
    // As `highlight_html`: an error tag isn't shown.
    let tag = match typst_syntax::highlight(node) {
        Some(Tag::Error) | None => inherited,
        own => own,
    };
    let text = node.leaf_text();
    if text.is_empty() {
        for child in node.children() {
            walk(&child, tag, at, out);
        }
        return;
    }
    let start = *at;
    let units = u32::try_from(text.encode_utf16().count()).unwrap_or(u32::MAX);
    *at = at.saturating_add(units);
    let Some(tag) = tag else {
        return;
    };
    let class = tag.css_class().trim_start_matches("typ-");
    match out.last_mut() {
        Some(last) if last.end == start && last.tag == class => last.end = *at,
        _ => out.push(HighlightToken {
            start,
            end: *at,
            tag: class.to_owned(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The text and tag of each token of `source`.
    fn seen(source: &str, math: bool) -> Vec<(String, String)> {
        let units: Vec<u16> = source.encode_utf16().collect();
        tokens(source, math)
            .into_iter()
            .map(|t| {
                let text = String::from_utf16(&units[t.start as usize..t.end as usize]).unwrap();
                (text, t.tag)
            })
            .collect()
    }

    #[test]
    fn a_call_should_tag_its_name_and_its_string_argument() {
        let tokens = seen(r#"#figure(caption: [A], "x")"#, false);
        assert!(tokens.contains(&("#figure".into(), "func".into())), "{tokens:?}");
        assert!(tokens.contains(&("\"x\"".into(), "str".into())), "{tokens:?}");
    }

    #[test]
    fn offsets_should_count_utf16_units_past_an_emoji() {
        let tokens = seen("😀 #let x = 1", false);
        assert!(tokens.contains(&("#let".into(), "key".into())), "{tokens:?}");
        assert!(tokens.contains(&("1".into(), "num".into())), "{tokens:?}");
    }

    #[test]
    fn math_should_be_parsed_as_math_when_asked() {
        let math = tokens("x^2 + sum_i", true);
        assert!(math.iter().any(|t| t.tag == "math-op"), "{math:?}");
        assert_ne!(math, tokens("x^2 + sum_i", false));
    }

    #[test]
    fn tokens_should_not_overlap_and_should_stay_in_the_source() {
        let source = "= Title\n#let x = 1 // note\n*bold* $y$";
        let length = u32::try_from(source.encode_utf16().count()).unwrap();
        let tokens = tokens(source, false);
        assert!(tokens.windows(2).all(|w| w[0].end <= w[1].start), "{tokens:?}");
        assert!(tokens.iter().all(|t| t.start < t.end && t.end <= length));
    }
}
