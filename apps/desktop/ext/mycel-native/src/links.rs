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

/// Every stored link.
#[expect(
    clippy::let_and_return,
    reason = "the statement must go before the connection guard"
)]
pub(crate) fn all(store: &Store) -> Result<Vec<Link>, String> {
    let conn = store.conn();
    let mut stmt = conn
        .prepare("SELECT path, disk, saved FROM links")
        .map_err(|e| e.to_string())?;
    let links = stmt
        .query_map([], |row| {
            Ok(Link {
                path: row.get(0)?,
                disk: row.get(1)?,
                saved: row.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string());
    links
}

/// The path of every linked page's file, by page id: where on this device
/// each open-file page's file is. The index doesn't hold these paths, so they
/// never reach another device.
pub(crate) fn paths(store: &Store) -> Result<std::collections::HashMap<String, String>, String> {
    Ok(all_with_pages(store)?.into_iter().map(|(page, link)| (page, link.path)).collect())
}

/// Every stored link, with its page's id.
#[expect(
    clippy::let_and_return,
    reason = "the statement must go before the connection guard"
)]
fn all_with_pages(store: &Store) -> Result<Vec<(String, Link)>, String> {
    let conn = store.conn();
    let mut stmt = conn
        .prepare("SELECT page_id, path, disk, saved FROM links")
        .map_err(|e| e.to_string())?;
    let links = stmt
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                Link {
                    path: row.get(1)?,
                    disk: row.get(2)?,
                    saved: row.get(3)?,
                },
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string());
    links
}

/// Notes that Mycel wrote `disk` to linked file `path`, from page source
/// `saved`; a path no page is linked to is left alone.
pub(crate) fn note_written(store: &Store, path: &str, disk: &[u8], saved: &str) -> Result<(), String> {
    store
        .conn()
        .execute(
            "UPDATE links SET disk = ?2, saved = ?3 WHERE path = ?1",
            params![path, disk, saved],
        )
        .map(drop)
        .map_err(|e| e.to_string())
}

/// Moves page `page_id`'s link to `path` (its file was renamed), keeping
/// what is known about it and its other files.
pub(crate) fn move_link(store: &Store, page_id: &str, path: &str) -> Result<(), String> {
    store
        .conn()
        .execute("UPDATE links SET path = ?2 WHERE page_id = ?1", [page_id, path])
        .map(drop)
        .map_err(|e| e.to_string())
}

/// What Mycel last read or wrote of linked page `page_id`'s other files (a
/// folder project's chapters, bibliography, images), by path relative to
/// the linked file's folder (main's `link_files`).
#[expect(
    clippy::let_and_return,
    reason = "the statement must go before the connection guard"
)]
pub(crate) fn link_files(store: &Store, page_id: &str) -> Result<Vec<(String, Vec<u8>)>, String> {
    let conn = store.conn();
    let mut stmt = conn
        .prepare("SELECT rel, disk FROM link_files WHERE page_id = ?1 ORDER BY rel")
        .map_err(|e| e.to_string())?;
    let files = stmt
        .query_map([page_id], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string());
    files
}

/// Notes that linked page `page_id`'s file `rel` is `disk` on disk now.
pub(crate) fn set_link_file(store: &Store, page_id: &str, rel: &str, disk: &[u8]) -> Result<(), String> {
    store
        .conn()
        .execute(
            "INSERT INTO link_files (page_id, rel, disk) VALUES (?1, ?2, ?3)
             ON CONFLICT (page_id, rel) DO UPDATE SET disk = excluded.disk",
            params![page_id, rel, disk],
        )
        .map(drop)
        .map_err(|e| e.to_string())
}

/// Makes `files` all that is known of linked page `page_id`'s other files.
pub(crate) fn replace_link_files(store: &Store, page_id: &str, files: &[(String, Vec<u8>)]) -> Result<(), String> {
    let mut conn = store.conn();
    let run = |conn: &mut rusqlite::Connection| -> rusqlite::Result<()> {
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM link_files WHERE page_id = ?1", [page_id])?;
        for (rel, disk) in files {
            tx.execute(
                "INSERT INTO link_files (page_id, rel, disk) VALUES (?1, ?2, ?3)",
                params![page_id, rel, disk],
            )?;
        }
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
    fn paths_should_name_each_linked_page_s_file() {
        let store = Store::in_memory();
        set_link(&store, "p", &link_to("/a.typ", "")).unwrap();
        set_link(&store, "q", &link_to("/b.typ", "")).unwrap();
        let paths = paths(&store).unwrap();
        assert_eq!(paths.len(), 2);
        assert_eq!(paths["q"], "/b.typ");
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

    #[test]
    fn link_files_should_be_replaced_and_updated_per_file() {
        let store = Store::in_memory();
        set_link(&store, "p", &link_to("/a/main.typ", "")).unwrap();
        replace_link_files(&store, "p", &[("ch1.typ".into(), b"one".to_vec()), ("x.png".into(), b"png".to_vec())]).unwrap();
        set_link_file(&store, "p", "ch1.typ", b"two").unwrap();
        replace_link_files(&store, "q", &[]).unwrap();
        assert_eq!(
            link_files(&store, "p").unwrap(),
            [("ch1.typ".to_owned(), b"two".to_vec()), ("x.png".to_owned(), b"png".to_vec())]
        );
    }

    #[test]
    fn a_write_should_update_the_link_of_its_path_only() {
        let store = Store::in_memory();
        set_link(&store, "p", &link_to("/a.typ", "= Hi")).unwrap();
        note_written(&store, "/a.typ", b"= Bye", "= Bye").unwrap();
        note_written(&store, "/b.typ", b"x", "x").unwrap();
        let all = all(&store).unwrap();
        assert_eq!(
            all,
            [Link {
                path: "/a.typ".into(),
                disk: Some(b"= Bye".to_vec()),
                saved: "= Bye".into(),
            }]
        );
    }
}
