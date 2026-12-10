//! `Mycel --thumbnail <input> <output> [size]`: the file-manager thumbnailer
//! (main's `thumbnail.rs`).
//!
//! A `.mycel` file carries a PNG of its first page at `.mycel/thumbnail.png`
//! ([`crate::bundle::THUMBNAIL`]). File managers run this through a
//! freedesktop `.thumbnailer` file and scale the PNG it writes, so `size` is
//! accepted and not used. Nothing is rendered: a file without a thumbnail
//! gets none.
//!
//! NSH's runner has no command-line hook, but its generated `main` builds the
//! app's UI set ([`crate::native`]) before it starts the platform: before the
//! window, and before a second launch is handed to a running one. That is
//! where [`run_if_asked`] runs.

use std::ffi::OsString;
use std::io::{Read, Seek};
use std::path::Path;

use crate::bundle::THUMBNAIL;

/// The largest thumbnail read. Mycel writes ~20 KB; this bounds a hostile
/// file whose entry claims a small size and inflates to far more.
const MAX_THUMBNAIL_BYTES: u64 = 8 * 1024 * 1024;

const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";

const USAGE: &str = "usage: Mycel --thumbnail <input> <output> [size]";

/// Runs the thumbnailer when `args` (without the program name) start with
/// `--thumbnail`; `None` otherwise, so the app starts as usual.
pub(crate) fn command(args: &[OsString]) -> Option<Result<(), String>> {
    let (flag, rest) = args.split_first()?;
    if flag != "--thumbnail" {
        return None;
    }
    Some(match rest {
        [input, output] | [input, output, _] => write_thumbnail(Path::new(input), Path::new(output)),
        _ => Err(USAGE.to_owned()),
    })
}

/// When this process was started as the thumbnailer, does that and exits
/// (status 0 when a thumbnail was written, else 1 with the reason on
/// standard error); otherwise returns.
pub(crate) fn run_if_asked() {
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    let Some(result) = command(&args) else {
        return;
    };
    let code = match result {
        Ok(()) => 0,
        Err(error) => {
            #[expect(clippy::print_stderr, reason = "a command-line run, before any logger")]
            {
                eprintln!("Mycel: {error}");
            }
            1
        }
    };
    #[expect(clippy::exit, reason = "the thumbnailer is the whole run: no window may open")]
    std::process::exit(code);
}

/// Copies the thumbnail inside the `.mycel` file at `input` to `output`.
///
/// # Errors
///
/// When `input` can't be read, isn't a zip, has no thumbnail, or its
/// thumbnail isn't a PNG of a sane size; or when `output` can't be written.
fn write_thumbnail(input: &Path, output: &Path) -> Result<(), String> {
    let file = std::fs::File::open(input).map_err(|e| format!("can't read {}: {e}", input.display()))?;
    let png = read_thumbnail(file)?;
    std::fs::write(output, png).map_err(|e| format!("can't write {}: {e}", output.display()))
}

/// The PNG stored at [`THUMBNAIL`] in the zip `archive`.
fn read_thumbnail<R: Read + Seek>(archive: R) -> Result<Vec<u8>, String> {
    let not_mycel = |e: zip::result::ZipError| format!("not a .mycel file with a thumbnail: {e}");
    let mut zip = zip::ZipArchive::new(archive).map_err(not_mycel)?;
    let entry = zip.by_name(THUMBNAIL).map_err(not_mycel)?;
    let mut png = Vec::new();
    entry
        .take(MAX_THUMBNAIL_BYTES + 1)
        .read_to_end(&mut png)
        .map_err(|e| format!("can't read the thumbnail: {e}"))?;
    if png.len() as u64 > MAX_THUMBNAIL_BYTES {
        return Err(format!("the thumbnail is over {MAX_THUMBNAIL_BYTES} bytes"));
    }
    if !png.starts_with(PNG_SIGNATURE) {
        return Err("the thumbnail isn't a PNG".to_owned());
    }
    Ok(png)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write as _};
    use zip::write::SimpleFileOptions;

    fn archive(entries: &[(&str, &[u8])], method: zip::CompressionMethod) -> Cursor<Vec<u8>> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in entries {
            writer
                .start_file(*name, SimpleFileOptions::default().compression_method(method))
                .unwrap();
            writer.write_all(data).unwrap();
        }
        let mut bytes = writer.finish().unwrap();
        bytes.set_position(0);
        bytes
    }

    fn png() -> Vec<u8> {
        [PNG_SIGNATURE, b"rest of the image"].concat()
    }

    fn args(list: &[&str]) -> Vec<OsString> {
        list.iter().map(OsString::from).collect()
    }

    #[test]
    fn read_thumbnail_should_return_the_png_when_stored_or_deflated() {
        for method in [zip::CompressionMethod::Stored, zip::CompressionMethod::Deflated] {
            let zip = archive(&[("main.typ", b"= Hi"), (THUMBNAIL, &png())], method);
            assert_eq!(read_thumbnail(zip).unwrap(), png());
        }
    }

    #[test]
    fn read_thumbnail_should_fail_without_one_a_png_or_a_zip() {
        let none = archive(&[("main.typ", b"= Hi")], zip::CompressionMethod::Stored);
        assert!(read_thumbnail(none).unwrap_err().contains("not a .mycel file"));
        let svg = archive(&[(THUMBNAIL, b"<svg/>")], zip::CompressionMethod::Stored);
        assert_eq!(read_thumbnail(svg).unwrap_err(), "the thumbnail isn't a PNG");
        assert!(read_thumbnail(Cursor::new(b"= Hi".to_vec())).is_err());
    }

    #[test]
    fn command_should_ignore_other_arguments_and_refuse_a_missing_output() {
        assert!(command(&args(&["notes.mycel"])).is_none());
        assert!(command(&[]).is_none());
        assert_eq!(command(&args(&["--thumbnail", "a.mycel"])), Some(Err(USAGE.to_owned())));
    }

    #[test]
    fn command_should_write_the_thumbnail_of_a_mycel_file_mycel_wrote() {
        let dir = std::env::temp_dir().join(format!("mycel-native-thumb-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let bytes = crate::bundle::pack("a", "= Hi", &[], &[], Some(&png())).unwrap();
        let (input, output) = (dir.join("a.mycel"), dir.join("a.png"));
        std::fs::write(&input, bytes).unwrap();
        let run = args(&["--thumbnail", input.to_str().unwrap(), output.to_str().unwrap(), "256"]);
        assert_eq!(command(&run), Some(Ok(())));
        assert_eq!(std::fs::read(&output).unwrap(), png());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
