//! The names of a workspace's documents in the store, in one place.
//!
//! Every document of a workspace is named after the workspace's id:
//! `ws/<workspace>/index` for its index and `ws/<workspace>/page/<page>` for
//! a page. The ids are opaque strings (the sync protocol will make workspace
//! ids self-certifying, a hash of a key), so `%` and `/` in them are escaped
//! and `/` stays a separator: no workspace's names start with another's.
//!
//! Before this, the first workspace's documents were `mycel-index` and
//! `mycel-page-<id>`, and other workspaces' had a `mycel-ws-<id>-` prefix
//! ([`legacy_index`], [`legacy_page`]); `upgrade.rs` renames them.

/// `id` with `%` and `/` percent-escaped.
fn escaped(id: &str) -> String {
    let mut out = String::with_capacity(id.len());
    for c in id.chars() {
        match c {
            '%' => out.push_str("%25"),
            '/' => out.push_str("%2F"),
            c => out.push(c),
        }
    }
    out
}

/// What the names of workspace `workspace`'s documents start with.
pub(crate) fn workspace_prefix(workspace: &str) -> String {
    format!("ws/{}/", escaped(workspace))
}

/// The name of workspace `workspace`'s index document.
pub(crate) fn index(workspace: &str) -> String {
    format!("{}index", workspace_prefix(workspace))
}

/// The name of page `page`'s document in workspace `workspace`.
pub(crate) fn page(workspace: &str, page: &str) -> String {
    format!("{}page/{}", workspace_prefix(workspace), escaped(page))
}

/// The id of the page named `name` in workspace `workspace`, when `name` is
/// one of its pages.
pub(crate) fn page_id(workspace: &str, name: &str) -> Option<String> {
    let rest = name.strip_prefix(&workspace_prefix(workspace))?.strip_prefix("page/")?;
    Some(rest.replace("%2F", "/").replace("%25", "%"))
}

/// The index's name before documents were named by workspace id: the
/// registry's `prefix` then `mycel-index`.
pub(crate) fn legacy_index(prefix: &str) -> String {
    format!("{prefix}mycel-index")
}

/// The page id of a document named before documents were named by
/// workspace id (`<prefix>mycel-page-<id>`), when `name` is one.
pub(crate) fn legacy_page(prefix: &str, name: &str) -> Option<String> {
    let id = name.strip_prefix(prefix)?.strip_prefix("mycel-page-")?;
    (!id.is_empty()).then(|| id.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_should_start_with_the_workspace_id_and_read_back() {
        assert_eq!(index("w1"), "ws/w1/index");
        assert_eq!(page("w1", "p1"), "ws/w1/page/p1");
        assert_eq!(page_id("w1", &page("w1", "a/b%c")).as_deref(), Some("a/b%c"));
        assert_eq!(page_id("w2", &page("w1", "p1")), None);
        assert_eq!(page_id("w1", &index("w1")), None);
    }

    #[test]
    fn a_workspace_id_with_a_slash_should_not_reach_into_another_s_names() {
        let tricky = page("a/page/b", "c");
        assert!(!tricky.starts_with(&workspace_prefix("a")), "{tricky}");
        assert_eq!(page_id("a/page/b", &tricky).as_deref(), Some("c"));
    }

    #[test]
    fn legacy_names_should_be_read_with_and_without_a_prefix() {
        assert_eq!(legacy_index(""), "mycel-index");
        assert_eq!(legacy_page("", "mycel-page-p1").as_deref(), Some("p1"));
        assert_eq!(legacy_page("", "mycel-ws-w-mycel-page-p1"), None);
        assert_eq!(legacy_page("mycel-ws-w-", "mycel-ws-w-mycel-page-p1").as_deref(), Some("p1"));
    }
}
