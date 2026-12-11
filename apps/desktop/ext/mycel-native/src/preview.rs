//! The main file the preview compiles around a page, as the web app's
//! `previewMain` (`apps/web/src/engine-host.ts`) writes it: Mycel's default
//! template unless the page has its own, the preview's checkboxes, then the
//! page itself, `/doc.typ`. The page stays portable Typst; what only the
//! preview shows lives in this file.

use mycel_doc_model::Node;
use serde_json::Value;

/// Where the page is in the engine's project.
pub(crate) const DOC_PATH: &str = "/doc.typ";

/// Mycel's default template, which looks like the editor (a copy of the web app's, `../typst/`).
const DEFAULT_TEMPLATE: &str = include_str!("../typst/default-template.typ");
/// Task items as checkboxes (a copy of the web app's, `../typst/`).
const CHECKBOXES: &str = include_str!("../typst/preview-checkboxes.typ");
/// The default template's function.
const DEFAULT_NAME: &str = "mycel-default";
/// The page's options for the default template: `[{ name, value }]`.
const DEFAULT_ARGS_ATTR: &str = "defaultTemplateArgs";

/// The main file around page `doc`.
pub(crate) fn main(doc: &Node) -> String {
    let own = doc.attrs.get("template").is_some_and(|t| !t.is_null()) || owns_layout(&doc.content);
    let template = if own {
        String::new()
    } else {
        format!(
            "{DEFAULT_TEMPLATE}\n{}\n",
            show(doc.attrs.get(DEFAULT_ARGS_ATTR))
        )
    };
    format!("{template}{CHECKBOXES}\n#include \"{DOC_PATH}\"\n")
}

/// The main file around page `source`, with `default_args` (JSON
/// `[{ name, value }]`, the page's `defaultTemplateArgs`): the Typst text
/// doesn't carry those options, only the editor's document does (main's
/// engine host compiles the block document, attributes and all). Text that
/// isn't JSON is left out.
pub(crate) fn main_of(source: &str, default_args: Option<&str>) -> String {
    let mut doc = mycel_doc_model::from_typst(source);
    if let Some(args) = default_args.and_then(|text| serde_json::from_str::<Value>(text).ok()) {
        doc.attrs.insert(DEFAULT_ARGS_ATTR.into(), args);
    }
    main(&doc)
}

/// `#show: mycel-default`, with the page's named options.
fn show(args: Option<&Value>) -> String {
    let named: Vec<String> = args
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|arg| {
            let name = arg.get("name")?.as_str().filter(|n| !n.is_empty())?;
            let value = arg.get("value")?.as_str()?;
            Some(format!("{name}: {value}"))
        })
        .collect();
    if named.is_empty() {
        format!("#show: {DEFAULT_NAME}")
    } else {
        format!("#show: {DEFAULT_NAME}.with({})", named.join(", "))
    }
}

/// Whether the page sets up its own layout, so the default template would
/// fight it: Typst blocks that `#set page(..)`, or that import something and
/// `#show:` everything (a template written out by hand).
fn owns_layout(blocks: &[Node]) -> bool {
    let mut imports = false;
    let mut shows_all = false;
    for block in blocks
        .iter()
        .filter(|b| b.kind == mycel_doc_model::kind::RAW_TYPST)
    {
        let Some(source) = block.attrs.get("source").and_then(Value::as_str) else {
            continue;
        };
        for line in source.lines() {
            let line = line.trim_start_matches([' ', '\t']);
            // `#set page(`, with blanks after `#set` and maybe before `(`.
            if let Some(rest) = line.strip_prefix("#set")
                && rest.starts_with([' ', '\t'])
                && let Some(rest) = rest.trim_start_matches([' ', '\t']).strip_prefix("page")
                && rest.trim_start_matches([' ', '\t']).starts_with('(')
            {
                return true;
            }
            // `#import` as a whole word.
            imports |= line
                .strip_prefix("#import")
                .is_some_and(|r| !r.starts_with(|c: char| c.is_alphanumeric() || c == '_'));
            shows_all |= line
                .strip_prefix("#show")
                .is_some_and(|r| r.trim_start_matches([' ', '\t']).starts_with(':'));
        }
    }
    imports && shows_all
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(source: &str) -> Node {
        mycel_doc_model::from_typst(source)
    }

    #[test]
    fn a_page_without_a_template_gets_the_default_one_around_it() {
        let main = main(&raw("= Hi"));
        assert!(main.contains("#let mycel-default("));
        assert!(main.contains("\n#show: mycel-default\n"));
        assert!(main.ends_with("#include \"/doc.typ\"\n"));
    }

    #[test]
    fn the_page_s_options_go_to_the_default_template() {
        let mut doc = raw("= Hi");
        doc.attrs.insert(
            DEFAULT_ARGS_ATTR.into(),
            serde_json::json!([{ "name": "paper", "value": "\"a5\"" }, { "name": "font", "value": "\"Inter\"" }]),
        );
        assert!(main(&doc).contains("#show: mycel-default.with(paper: \"a5\", font: \"Inter\")"));
    }

    #[test]
    fn options_given_beside_the_typst_should_reach_the_default_template() {
        let args = r#"[{ "name": "paper", "value": "\"a5\"" }]"#;
        assert!(main_of("= Hi", Some(args)).contains("#show: mycel-default.with(paper: \"a5\")"));
        assert!(main_of("= Hi", Some("not json")).contains("\n#show: mycel-default\n"));
        assert!(main_of("= Hi", None).contains("\n#show: mycel-default\n"));
    }

    #[test]
    fn a_page_that_sets_up_its_own_layout_gets_no_default_template() {
        for source in [
            "#set page(paper: \"a5\")\n= Hi",
            "#import \"@preview/charged-ieee:0.1.4\": ieee\n#show: ieee.with(title: [T])\n= Hi",
        ] {
            let main = main(&raw(source));
            assert!(!main.contains("#show: mycel-default"), "{source}");
            assert!(main.contains("mycel-checkbox"), "{source}");
        }
        // Only a `page` set rule counts.
        assert!(main(&raw("#set text(size: 12pt)\n= Hi")).contains("#show: mycel-default"));
    }
}
