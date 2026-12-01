//! Helpers shared by the app's commands: errors as strings for JavaScript,
//! raw IPC bodies, and percent-encoded headers (`encodeURIComponent`).

use tauri::ipc::{InvokeBody, Request};

/// Command errors reach JavaScript as rejected promises with this message.
pub type CommandResult<T> = Result<T, String>;

/// The raw body of a bytes command.
pub fn body(request: &Request<'_>) -> CommandResult<Vec<u8>> {
    match request.body() {
        InvokeBody::Raw(data) => Ok(data.clone()),
        InvokeBody::Json(_) => Err("expected a raw body".to_owned()),
    }
}

/// A percent-encoded header of a bytes command.
pub fn header(request: &Request<'_>, name: &str) -> CommandResult<String> {
    let value = request
        .headers()
        .get(name)
        .ok_or_else(|| format!("missing header `{name}`"))?
        .to_str()
        .map_err(|e| format!("header `{name}`: {e}"))?;
    percent_decode(value)
        .ok_or_else(|| format!("header `{name}` is not valid percent-encoded UTF-8"))
}

/// Decode `%XX` escapes (as `encodeURIComponent` writes them).
fn percent_decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while let Some(&b) = bytes.get(i) {
        if b == b'%' {
            let hex = std::str::from_utf8(bytes.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

pub fn to_string(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn percent_decode_should_decode_encode_uri_component_output() {
        assert_eq!(
            percent_decode("%40preview%2Fdemo%3A0.1.0").as_deref(),
            Some("@preview/demo:0.1.0")
        );
    }

    #[test]
    fn percent_decode_should_decode_multibyte_utf8() {
        assert_eq!(
            percent_decode("kuva%20%C3%A4.png").as_deref(),
            Some("kuva ä.png")
        );
    }

    #[test]
    fn percent_decode_should_reject_truncated_escape() {
        assert_eq!(percent_decode("abc%4"), None);
    }
}
