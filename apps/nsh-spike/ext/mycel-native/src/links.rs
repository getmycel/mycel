//! Links between workspace pages and the files on disk they were opened
//! from, as the Tauri app keeps them (`store.rs` `links`, `files.rs`
//! `link_get` / `link_find` / `link_opened`): an opened `.typ` or `.mycel`
//! file is a page of the workspace whose index entry names the file
//! (`file`), and the `links` table remembers what was on disk and what the
//! page's source was when Mycel last read or wrote it.

use rusqlite::{OptionalExtension as _, params};

use crate::store::Store;

/// A page's link to a file, as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Link {
    /// The file's absolute path.
    pub path: String,
    /// The file's bytes when Mycel last read or wrote it; `None` before the
    /// first save of a "Save as".
    pub disk: Option<Vec<u8>>,
    /// The page's Typst source as of that read or write: the page has
    /// unsaved changes while its source differs.
    pub saved: String,
}

/// Page `page_id`'s link, when it has one.
pub(crate) fn link(store: &Store, page_id: &str) -> Result<Option<Link>, String> {
    store
        .conn()
        .query_row(
            "SELECT path, disk, saved FROM links WHERE page_id = ?1",
            [page_id],
            |row| {
                Ok(Link {
                    path: row.get(0)?,
                    disk: row.get(1)?,
                    saved: row.get(2)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())
}

/// The page linked to the file at `path`, when one is.
pub(crate) fn page_for_path(store: &Store, path: &str) -> Result<Option<String>, String> {
    store
        .conn()
        .query_row("SELECT page_id FROM links WHERE path = ?1", [path], |row| {
            row.get(0)
        })
        .optional()
        .map_err(|e| e.to_string())
}

/// Links page `page_id` to `link.path`, replacing the page's other link and
/// the path's other page: a file is one page's, a page one file's. What was
/// known about the other files of a link that changed starts over.
pub(crate) fn set_link(store: &Store, page_id: &str, link: &Link) -> Result<(), String> {
    let mut conn = store.conn();
    let run = |conn: &mut rusqlite::Connection| -> rusqlite::Result<()> {
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM link_files WHERE page_id IN (
                SELECT page_id FROM links
                WHERE (page_id = ?1 AND path <> ?2) OR (path = ?2 AND page_id <> ?1)
            )",
            params![page_id, link.path],
        )?;
        tx.execute(
            "DELETE FROM links WHERE page_id = ?1 OR path = ?2",
            params![page_id, link.path],
        )?;
        tx.execute(
            "INSERT INTO links (page_id, path, disk, saved) VALUES (?1, ?2, ?3, ?4)",
            params![page_id, link.path, link.disk, link.saved],
        )?;
        tx.commit()
    };
    run(&mut conn).map_err(|e| e.to_string())
}

/// Removes page `page_id`'s link and what was known about its other files.
pub(crate) fn remove_link(store: &Store, page_id: &str) -> Result<(), String> {
    let mut conn = store.conn();
    let run = |conn: &mut rusqlite::Connection| -> rusqlite::Result<()> {
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM links WHERE page_id = ?1", [page_id])?;
        tx.execute("DELETE FROM link_files WHERE page_id = ?1", [page_id])?;
        tx.commit()
    };
    run(&mut conn).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link_to(path: &str, saved: &str) -> Link {
        Link {
            path: path.into(),
            disk: Some(b"= Hi".to_vec()),
            saved: saved.into(),
        }
    }

    #[test]
    fn a_link_should_be_found_by_page_and_by_path() {
        let store = Store::in_memory();
        set_link(&store, "p", &link_to("/a.typ", "= Hi")).unwrap();
        assert_eq!(link(&store, "p").unwrap(), Some(link_to("/a.typ", "= Hi")));
        assert_eq!(page_for_path(&store, "/a.typ").unwrap().as_deref(), Some("p"));
        assert_eq!(page_for_path(&store, "/b.typ").unwrap(), None);
    }

    #[test]
    fn a_file_linked_to_another_page_should_leave_the_first() {
        let store = Store::in_memory();
        set_link(&store, "p", &link_to("/a.typ", "")).unwrap();
        set_link(&store, "q", &link_to("/a.typ", "")).unwrap();
        assert_eq!(link(&store, "p").unwrap(), None);
        assert_eq!(page_for_path(&store, "/a.typ").unwrap().as_deref(), Some("q"));
    }

    #[test]
    fn a_removed_link_should_find_nothing() {
        let store = Store::in_memory();
        set_link(&store, "p", &link_to("/a.typ", "")).unwrap();
        remove_link(&store, "p").unwrap();
        assert_eq!(link(&store, "p").unwrap(), None);
        assert_eq!(page_for_path(&store, "/a.typ").unwrap(), None);
    }

    #[test]
    fn a_page_linked_elsewhere_should_drop_its_old_path() {
        let store = Store::in_memory();
        set_link(&store, "p", &link_to("/a.typ", "")).unwrap();
        set_link(&store, "p", &link_to("/b.typ", "")).unwrap();
        assert_eq!(page_for_path(&store, "/a.typ").unwrap(), None);
        assert_eq!(link(&store, "p").unwrap().map(|l| l.path).as_deref(), Some("/b.typ"));
    }
}
