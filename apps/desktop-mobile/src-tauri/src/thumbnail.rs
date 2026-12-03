//! `mycel-app --thumbnail <input> <output> [size]`: the file-manager thumbnailer.
//!
//! A `.mycel` file carries a PNG of its first page at `.mycel/thumbnail.png`
//! (written by the app, `apps/web/src/utils/thumbnail.ts`). File managers run
//! this through `linux/mycel.thumbnailer` (KDE's KIO and GNOME both read
//! freedesktop `.thumbnailer` files) and cache the PNG it writes; they scale it
//! to the size they asked for, so `size` is accepted and not used. Nothing is
//! rendered here: a file without a thumbnail gets none.

use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

/// Where a `.mycel` file keeps its thumbnail.
const THUMBNAIL_PATH: &str = ".mycel/thumbnail.png";

/// The largest thumbnail read. Mycel writes ~20 KB; this bounds a hostile file
/// whose entry claims a small size and inflates to far more.
const MAX_THUMBNAIL_BYTES: u64 = 8 * 1024 * 1024;

const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";

/// Why no thumbnail was written.
#[derive(Debug, thiserror::Error)]
pub enum ThumbnailError {
    /// The arguments aren't `<input> <output> [size]`.
    #[error("usage: mycel-app --thumbnail <input> <output> [size]")]
    Usage,
    /// The input file can't be opened.
    #[error("can't read {0}: {1}")]
    Open(String, io::Error),
    /// The input isn't a zip, or has no thumbnail.
    #[error("not a .mycel file with a thumbnail: {0}")]
    Archive(#[from] zip::result::ZipError),
    /// The thumbnail is over [`MAX_THUMBNAIL_BYTES`].
    #[error("the thumbnail is over {MAX_THUMBNAIL_BYTES} bytes")]
    TooLarge,
    /// The thumbnail entry doesn't start with the PNG signature.
    #[error("the thumbnail isn't a PNG")]
    NotPng,
    /// The thumbnail entry can't be read (a corrupt zip).
    #[error("can't read the thumbnail: {0}")]
    Read(io::Error),
    /// The output file can't be written.
    #[error("can't write {0}: {1}")]
    Write(String, io::Error),
}

/// Runs the thumbnailer when `args` (without the program name) start with
/// `--thumbnail`; `None` otherwise, so the app starts as usual.
pub fn command(args: &[String]) -> Option<Result<(), ThumbnailError>> {
    let (flag, rest) = args.split_first()?;
    if flag != "--thumbnail" {
        return None;
    }
    Some(match rest {
        [input, output] | [input, output, _] => write_thumbnail(Path::new(input), Path::new(output)),
        _ => Err(ThumbnailError::Usage),
    })
}

/// Copy the thumbnail inside the `.mycel` file at `input` to `output`.
///
/// # Errors
///
/// When `input` can't be read, isn't a zip, has no thumbnail, or its thumbnail
/// isn't a PNG of a sane size; or when `output` can't be written.
pub fn write_thumbnail(input: &Path, output: &Path) -> Result<(), ThumbnailError> {
    let file = File::open(input).map_err(|e| ThumbnailError::Open(input.display().to_string(), e))?;
    let png = read_thumbnail(file)?;
    std::fs::write(output, png).map_err(|e| ThumbnailError::Write(output.display().to_string(), e))
}

/// The PNG stored at [`THUMBNAIL_PATH`] in the zip `archive`.
///
/// # Errors
///
/// See [`write_thumbnail`].
pub fn read_thumbnail<R: Read + io::Seek>(archive: R) -> Result<Vec<u8>, ThumbnailError> {
    let mut zip = zip::ZipArchive::new(archive)?;
    let entry = zip.by_name(THUMBNAIL_PATH)?;
    let mut png = Vec::new();
    entry.take(MAX_THUMBNAIL_BYTES + 1).read_to_end(&mut png).map_err(ThumbnailError::Read)?;
    if png.len() as u64 > MAX_THUMBNAIL_BYTES {
        return Err(ThumbnailError::TooLarge);
    }
    if !png.starts_with(PNG_SIGNATURE) {
        return Err(ThumbnailError::NotPng);
    }
    Ok(png)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;

    fn archive(entries: &[(&str, &[u8])], method: zip::CompressionMethod) -> Cursor<Vec<u8>> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in entries {
            writer.start_file(*name, SimpleFileOptions::default().compression_method(method)).unwrap();
            writer.write_all(data).unwrap();
        }
        let mut bytes = writer.finish().unwrap();
        bytes.set_position(0);
        bytes
    }

    fn png() -> Vec<u8> {
        [PNG_SIGNATURE, b"rest of the image"].concat()
    }

    #[test]
    fn read_thumbnail_should_return_the_png_when_stored() {
        let zip = archive(&[("main.typ", b"= Hi"), (THUMBNAIL_PATH, &png())], zip::CompressionMethod::Stored);
        assert_eq!(read_thumbnail(zip).unwrap(), png());
    }

    #[test]
    fn read_thumbnail_should_return_the_png_when_deflated() {
        let zip = archive(&[(THUMBNAIL_PATH, &png())], zip::CompressionMethod::Deflated);
        assert_eq!(read_thumbnail(zip).unwrap(), png());
    }

    #[test]
    fn read_thumbnail_should_fail_when_the_file_has_none() {
        let zip = archive(&[("main.typ", b"= Hi")], zip::CompressionMethod::Stored);
        assert!(matches!(read_thumbnail(zip), Err(ThumbnailError::Archive(_))));
    }

    #[test]
    fn read_thumbnail_should_fail_when_the_entry_is_not_a_png() {
        let zip = archive(&[(THUMBNAIL_PATH, b"<svg/>")], zip::CompressionMethod::Stored);
        assert!(matches!(read_thumbnail(zip), Err(ThumbnailError::NotPng)));
    }

    #[test]
    fn read_thumbnail_should_fail_when_the_input_is_not_a_zip() {
        assert!(matches!(read_thumbnail(Cursor::new(b"= Hi".to_vec())), Err(ThumbnailError::Archive(_))));
    }

    #[test]
    fn command_should_ignore_other_arguments() {
        assert!(command(&["notes.mycel".to_owned()]).is_none());
    }

    #[test]
    fn command_should_refuse_a_missing_output() {
        assert!(matches!(command(&["--thumbnail".to_owned(), "a.mycel".to_owned()]), Some(Err(ThumbnailError::Usage))));
    }
}
