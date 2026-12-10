//! The editor's document is Mycel's with one difference: a call without a
//! body (`#repo-card("typst/typst")`) is a `functionCall` atom, which a node
//! view can show, where Mycel has a `functionBlock` with `hasBody: false`
//! and no content. NSH's node views render atoms only; a call with a body
//! stays a `functionBlock`, whose blocks the editor edits in place.

use mycel_doc_model::{Node, kind};
use serde_json::Value;

/// The editor's type for a call without a body.
const FUNCTION_CALL: &str = "functionCall";

/// Mycel's document as the editor's.
pub(crate) fn to_editor(node: &mut Node) {
    if node.kind == kind::FUNCTION_BLOCK
        && node.content.is_empty()
        && node.attrs.get("hasBody") != Some(&Value::Bool(true))
    {
        node.kind = FUNCTION_CALL.into();
    }
    node.content.iter_mut().for_each(to_editor);
}

/// The editor's document as Mycel's.
pub(crate) fn from_editor(node: &mut Node) {
    if node.kind == FUNCTION_CALL {
        node.kind = kind::FUNCTION_BLOCK.into();
    }
    node.content.iter_mut().for_each(from_editor);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_call_without_a_body_is_an_atom_in_the_editor_and_back() {
        let source = "#repo-card(\"typst/typst\")\n\n#note(title: \"T\")[\n  Hi\n]\n";
        let mut doc = mycel_doc_model::from_typst(source);
        let original = doc.clone();
        to_editor(&mut doc);
        let kinds: Vec<&str> = doc.content.iter().map(|n| n.kind.as_str()).collect();
        assert_eq!(kinds, [FUNCTION_CALL, kind::FUNCTION_BLOCK]);
        from_editor(&mut doc);
        assert_eq!(doc, original);
    }
}
