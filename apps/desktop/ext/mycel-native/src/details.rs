//! What a compile knew besides its pages, as the web app's "rendered"
//! message carries it (`apps/web/src/engine-host.ts`): the chapters a page
//! includes in reading order (`web/utils/includes.ts` `includeOrder`), what
//! the compile gave up fetching (`describeRequest`), and today's date for
//! `datetime.today()`.

use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};

use mycel_world::Request;
use typst_syntax::{SyntaxKind, SyntaxNode, ast};

/// The `.typ` files the main document `main` includes, in reading order
/// (depth first, each once), relative to the project (`chapters/one.typ`).
/// `texts` holds every Typst file's text by project path (`/doc.typ`). Only
/// literal paths count (`#include "intro.typ"`), not ones Typst computes.
pub(crate) fn include_order(texts: &HashMap<String, String>, main: &str) -> Vec<String> {
    fn visit(
        path: &str,
        texts: &HashMap<String, String>,
        seen: &mut HashSet<String>,
        order: &mut Vec<String>,
    ) {
        let Some(text) = texts.get(path) else {
            return;
        };
        for target in included_paths(&typst_syntax::parse(text)) {
            let Some(target) = resolve_from(path, &target) else {
                continue;
            };
            if !texts.contains_key(&target) || !seen.insert(target.clone()) {
                continue;
            }
            order.push(target[1..].to_owned());
            visit(&target, texts, seen, order);
        }
    }
    let mut seen = HashSet::from([main.to_owned()]);
    let mut order = Vec::new();
    visit(main, texts, &mut seen, &mut order);
    order
}

/// The literal paths of `root`'s `include` expressions, in source order.
fn included_paths(root: &SyntaxNode) -> Vec<String> {
    fn walk(node: &SyntaxNode, out: &mut Vec<String>) {
        if node.kind() == SyntaxKind::ModuleInclude
            && let Some(include) = node.cast::<ast::ModuleInclude>()
        {
            let mut source = include.source();
            while let ast::Expr::Parenthesized(inner) = source {
                source = inner.expr();
            }
            if let ast::Expr::Str(path) = source {
                out.push(path.get().to_string());
            }
            return;
        }
        for child in node.children() {
            walk(child, out);
        }
    }
    let mut out = Vec::new();
    walk(root, &mut out);
    out
}

/// `target` resolved as Typst does from project file `from` (both project
/// paths with a leading `/`); `None` when it climbs out of the project.
fn resolve_from(from: &str, target: &str) -> Option<String> {
    let mut parts: Vec<&str> = if target.starts_with('/') {
        Vec::new()
    } else {
        let mut base: Vec<&str> = from.split('/').skip(1).collect();
        base.pop();
        base
    };
    for part in target.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    Some(format!("/{}", parts.join("/")))
}

/// What a request the compile gave up on was for, for people: a package
/// spec, `font <family>`, or a `request()`'s URL (`describeRequest`).
pub(crate) fn describe(request: &Request) -> String {
    match request {
        Request::Package { spec } => spec.clone(),
        Request::Font { family } => format!("font {family}"),
        Request::Resource {
            kind, descriptor, ..
        } => descriptor
            .get("url")
            .and_then(serde_json::Value::as_str)
            .unwrap_or(kind)
            .to_owned(),
    }
}

/// Today's date on this machine, as year, month (1–12) and day (1–31): what
/// `datetime.today()` gives a document. In local time where the system says
/// what it is (Unix, Windows), else in UTC.
pub(crate) fn today() -> (i32, u8, u8) {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX));
    civil_date(now + utc_offset_seconds(now))
}

/// How far local time is ahead of UTC at `unix_seconds`, in seconds.
#[cfg(unix)]
#[allow(
    clippy::useless_conversion,
    irrefutable_let_patterns,
    reason = "`time_t` and `tm_gmtoff` are 64 bits on some targets and 32 on others"
)]
fn utc_offset_seconds(unix_seconds: i64) -> i64 {
    let Ok(time) = libc::time_t::try_from(unix_seconds) else {
        return 0;
    };
    // SAFETY: `localtime_r` writes only into `tm`, which lives for the call;
    // `time` is a valid `time_t`. It reads the time zone, which nothing in
    // this app changes while it runs.
    let mut tm: libc::tm = unsafe { std::mem::zeroed() };
    let filled = unsafe { libc::localtime_r(&time, &mut tm) };
    if filled.is_null() {
        0
    } else {
        i64::from(tm.tm_gmtoff)
    }
}

/// How far local time is ahead of UTC now, in seconds (`today` asks only
/// about now, which is what Windows answers for).
#[cfg(windows)]
fn utc_offset_seconds(_unix_seconds: i64) -> i64 {
    use windows_sys::Win32::System::Time::{GetTimeZoneInformation, TIME_ZONE_INFORMATION};
    // What `GetTimeZoneInformation` returns while daylight saving time is on
    // (and 1 while it is off); the crate names only the failure.
    const TIME_ZONE_ID_DAYLIGHT: u32 = 2;
    let mut info = TIME_ZONE_INFORMATION::default();
    // SAFETY: the call writes only into `info`, which lives for the call.
    let id = unsafe { GetTimeZoneInformation(&mut info) };
    if id == windows_sys::Win32::System::Time::TIME_ZONE_ID_INVALID {
        return 0;
    }
    // Windows counts minutes behind UTC: UTC = local + bias.
    let bias = info.Bias + if id == TIME_ZONE_ID_DAYLIGHT { info.DaylightBias } else { info.StandardBias };
    -i64::from(bias) * 60
}

/// How far local time is ahead of UTC: unknown here, so none.
#[cfg(not(any(unix, windows)))]
fn utc_offset_seconds(_unix_seconds: i64) -> i64 {
    0
}

/// The calendar date of `unix_seconds` (seconds since 1970-01-01, in the
/// time zone wanted), by Howard Hinnant's `civil_from_days`.
fn civil_date(unix_seconds: i64) -> (i32, u8, u8) {
    let days = unix_seconds.div_euclid(86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    (
        i32::try_from(year).unwrap_or(i32::MAX),
        // Both are in range by construction: 1–12 and 1–31.
        u8::try_from(month).unwrap_or(1),
        u8::try_from(day).unwrap_or(1),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(files: &[(&str, &str)]) -> HashMap<String, String> {
        files
            .iter()
            .map(|(p, t)| ((*p).to_owned(), (*t).to_owned()))
            .collect()
    }

    #[test]
    fn includes_should_follow_reading_order_depth_first_each_once() {
        let texts = texts(&[
            (
                "/doc.typ",
                "#include \"a.typ\"\n#include \"chapters/b.typ\"\n#include \"a.typ\"",
            ),
            ("/a.typ", "A"),
            ("/chapters/b.typ", "#include \"c.typ\"\n#include \"../a.typ\""),
            ("/chapters/c.typ", "C"),
        ]);
        assert_eq!(
            include_order(&texts, "/doc.typ"),
            ["a.typ", "chapters/b.typ", "chapters/c.typ"]
        );
    }

    #[test]
    fn includes_should_skip_comments_computed_paths_and_missing_files() {
        let texts = texts(&[
            (
                "/doc.typ",
                "// #include \"a.typ\"\n#include \"x\" + \".typ\"\n#include \"gone.typ\"\n#include(\"b.typ\")",
            ),
            ("/a.typ", "A"),
            ("/b.typ", "B"),
        ]);
        assert_eq!(include_order(&texts, "/doc.typ"), ["b.typ"]);
    }

    #[test]
    fn a_path_climbing_out_of_the_project_should_resolve_to_nothing() {
        assert_eq!(resolve_from("/doc.typ", "../x.typ"), None);
        assert_eq!(resolve_from("/a/doc.typ", "/b/./x.typ").as_deref(), Some("/b/x.typ"));
    }

    #[test]
    fn a_request_should_be_described_by_its_spec_font_or_url() {
        assert_eq!(
            describe(&Request::Font {
                family: "inter".into()
            }),
            "font inter"
        );
        let request = Request::Resource {
            kind: "http".into(),
            key: "k".into(),
            descriptor: serde_json::json!({ "url": "https://example.com/a" }),
        };
        assert_eq!(describe(&request), "https://example.com/a");
    }

    #[test]
    fn civil_date_should_read_days_since_the_epoch_as_a_calendar_date() {
        assert_eq!(civil_date(0), (1970, 1, 1));
        // 2024-02-29 12:00 UTC, a leap day.
        assert_eq!(civil_date(1_709_208_000), (2024, 2, 29));
        assert_eq!(civil_date(-86_400), (1969, 12, 31));
    }
}
