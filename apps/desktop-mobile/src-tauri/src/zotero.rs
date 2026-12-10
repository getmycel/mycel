//! Reads from the Zotero desktop app's local API (Zotero 7+, `localhost:23119/api/`).
//!
//! The webview can't call it itself: Zotero drops requests that look like
//! they come from a browser (a `Mozilla/` user agent or an `Origin` header,
//! `server.js` in Zotero's source) and sends no CORS headers. So the request
//! is made here, read-only (GET), and only for library paths.

use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::time::Duration;

use serde::Serialize;

/// Zotero's local server (the connector's port).
const PORT: u16 = 23119;
/// The largest answer read (a page of 100 items with BibTeX is far below it).
const MAX_RESPONSE: u64 = 32 * 1024 * 1024;

/// Why the local API couldn't be read.
#[derive(Debug, thiserror::Error)]
pub enum ZoteroError {
    /// Only `users/0/…` and `groups/<id>/…` paths with a plain query are allowed.
    #[error("not a Zotero library path: {0}")]
    BadPath(String),
    /// Nothing answers on the port: Zotero isn't running.
    #[error("Zotero isn't running")]
    NotRunning,
    #[error("couldn't read from Zotero: {0}")]
    Io(#[from] std::io::Error),
    #[error("Zotero sent an answer that isn't HTTP")]
    BadResponse,
}

impl Serialize for ZoteroError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// An answer from the local API.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ZoteroResponse {
    pub status: u16,
    /// The `Total-Results` header, when sent.
    pub total_results: Option<u64>,
    pub body: String,
}

/// Whether `path` reads a library: `users/0` or `groups/<id>`, then path
/// segments of letters and digits, then a query of URL-encoded characters.
/// Rules out other local endpoints, `..`, and anything that could break the
/// request line (spaces, line breaks).
fn is_library_path(path: &str) -> bool {
    let (route, query) = path.split_once('?').unwrap_or((path, ""));
    let mut segments = route.split('/');
    let library = match (segments.next(), segments.next()) {
        (Some("users"), Some("0")) => true,
        (Some("groups"), Some(id)) => !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()),
        _ => false,
    };
    library
        && segments.all(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric()))
        && query.bytes().all(|b| b.is_ascii_alphanumeric() || b"%=&+-_.,~".contains(&b))
}

/// Split a raw HTTP response into its status, `Total-Results` and body.
fn parse_response(raw: &[u8]) -> Result<ZoteroResponse, ZoteroError> {
    let split = raw.windows(4).position(|w| w == b"\r\n\r\n").ok_or(ZoteroError::BadResponse)?;
    let head = std::str::from_utf8(&raw[..split]).map_err(|_| ZoteroError::BadResponse)?;
    let mut lines = head.split("\r\n");
    let status = lines
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse().ok())
        .ok_or(ZoteroError::BadResponse)?;
    let total_results = lines
        .filter_map(|line| line.split_once(':'))
        .find(|(name, _)| name.trim().eq_ignore_ascii_case("total-results"))
        .and_then(|(_, value)| value.trim().parse().ok());
    let body = String::from_utf8_lossy(&raw[split + 4..]).into_owned();
    Ok(ZoteroResponse { status, total_results, body })
}

fn get(path: &str) -> Result<ZoteroResponse, ZoteroError> {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, PORT));
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(2)).map_err(|error| match error.kind() {
        std::io::ErrorKind::ConnectionRefused | std::io::ErrorKind::TimedOut => ZoteroError::NotRunning,
        _ => ZoteroError::Io(error),
    })?;
    stream.set_read_timeout(Some(Duration::from_secs(20)))?;
    stream.set_write_timeout(Some(Duration::from_secs(5)))?;
    // Zotero answers HTTP/1.0 and closes the connection, so the body runs to the end.
    write!(
        stream,
        "GET /api/{path} HTTP/1.1\r\nHost: localhost:{PORT}\r\nUser-Agent: Mycel\r\nZotero-API-Version: 3\r\nAccept: application/json\r\nConnection: close\r\n\r\n"
    )?;
    let mut raw = Vec::new();
    stream.take(MAX_RESPONSE).read_to_end(&mut raw)?;
    parse_response(&raw)
}

/// GET `path` (e.g. `users/0/items/top?q=…`) from the Zotero app's local API.
///
/// # Errors
/// [`ZoteroError::BadPath`] for a path outside a library,
/// [`ZoteroError::NotRunning`] when Zotero doesn't answer, and I/O errors.
#[tauri::command]
pub async fn zotero_local_get(path: String) -> Result<ZoteroResponse, ZoteroError> {
    if !is_library_path(&path) {
        return Err(ZoteroError::BadPath(path));
    }
    tauri::async_runtime::spawn_blocking(move || get(&path))
        .await
        .map_err(|error| ZoteroError::Io(std::io::Error::other(error.to_string())))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_library_path_should_accept_item_searches_in_the_user_and_group_libraries() {
        assert!(is_library_path("users/0/items/top?format=json&include=data%2Cbibtex&q=war+and+peace"));
        assert!(is_library_path("groups/42/items/top?itemType=-attachment"));
        assert!(is_library_path("users/0/groups"));
    }

    #[test]
    fn is_library_path_should_reject_other_endpoints_and_request_line_breaks() {
        for path in [
            "connector/ping",
            "users/1/items",
            "groups/abc/items",
            "users/0/../../connector/saveItems",
            "users/0/items?q=a b",
            "users/0/items?q=a\r\nX-Evil: 1",
            "users/0//items",
        ] {
            assert!(!is_library_path(path), "{path}");
        }
    }

    #[test]
    fn parse_response_should_read_status_total_and_body() {
        let raw = b"HTTP/1.0 200 OK\r\nContent-Type: application/json\r\nTotal-Results: 12\r\n\r\n[{\"key\":\"A\"}]";
        assert_eq!(
            parse_response(raw).unwrap(),
            ZoteroResponse { status: 200, total_results: Some(12), body: "[{\"key\":\"A\"}]".into() }
        );
    }

    /// Against a running Zotero with its local API on: `cargo test -p mycel-app zotero -- --ignored`.
    #[test]
    #[ignore = "needs the Zotero app running with its local API on"]
    fn get_should_read_items_with_bibtex_from_a_running_zotero() {
        let answer = get("users/0/items/top?format=json&include=data%2Cbibtex&limit=2&itemType=-attachment").unwrap();
        assert_eq!(answer.status, 200, "{}", answer.body);
        assert!(answer.total_results.is_some());
        assert!(answer.body.trim_start().starts_with('['), "{}", answer.body);
    }

    #[test]
    fn parse_response_should_fail_when_the_answer_has_no_header_end() {
        assert!(matches!(parse_response(b"garbage"), Err(ZoteroError::BadResponse)));
    }
}
