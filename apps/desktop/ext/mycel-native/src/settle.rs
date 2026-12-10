//! What a compile asks for, fetched: the web app's settle loop
//! (`packages/engine` `compileSettled`, its `appFetcher`) in Rust. A
//! compile reports what it lacks; this fetches it, gives it to the engine
//! and compiles again, until nothing new is asked for.
//!
//! - Packages come from Typst Universe, shared by every engine and kept on
//!   disk in the app's data folder (`packages/`), so they survive a restart
//!   (the web app keeps them in the Cache API); a published version never
//!   changes, so a kept archive is used as is. `@local` packages come from
//!   the open workspace's library (`library.rs`).
//! - `request()`s (`http`) go only to allowed hosts: those the built-in
//!   plugins' manifests name and those the open workspace granted
//!   (`library.rs`). Any other is answered with an error and reported, so
//!   the app can ask.
//! - Fonts a document names are not fetched: the desktop engine has the
//!   system's. A family Mycel can't ship (`Times New Roman`) is drawn with
//!   its stand-in (`TeX Gyre Termes`) when an engine has the stand-in.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::str::FromStr as _;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use mycel_world::{CompileOutput, Engine, Request, ResourceResponse};
use nsh_core::platform::HttpRequest;
use nsh_core::prelude::*;
use serde_json::Value;

/// As many rounds as the web app allows: a package can import another.
const MAX_ROUNDS: usize = 50;

type Shared = Arc<Mutex<Engine>>;

/// Runs `f` with `engine` locked, on a blocking thread.
pub(crate) async fn with<T: Send + 'static>(
    engine: &Shared,
    f: impl FnOnce(&mut Engine) -> T + Send + 'static,
) -> Result<T, String> {
    let engine = Arc::clone(engine);
    blocking(move || f(&mut engine.lock().unwrap_or_else(PoisonError::into_inner)))
        .await
        .map_err(|e| format!("the engine stopped: {e}"))
}

/// The last compile of a [`compile`], and what it couldn't be given.
pub(crate) struct Settled {
    pub output: CompileOutput,
    /// The hosts its `request()`s were refused.
    pub blocked: Vec<String>,
    /// Why what it asked for couldn't be had (a package's download).
    pub failures: Vec<String>,
}

/// Compiles `engine`'s project, fetching what each compile asks for and
/// compiling again, until it asks for nothing new.
pub(crate) async fn compile(engine: &Shared) -> Result<Settled, String> {
    let allowed = allowed_hosts(engine).await?;
    let mut asked = HashSet::new();
    let mut blocked = Vec::new();
    let mut failures = Vec::new();
    let mut output = with(engine, Engine::compile).await?;
    for _ in 1..MAX_ROUNDS {
        let fresh: Vec<Request> = output
            .requests
            .iter()
            .filter(|r| asked.insert(id(r)))
            .cloned()
            .collect();
        if fresh.is_empty() {
            break;
        }
        for request in fresh {
            resolve(engine, request, &allowed, &mut blocked, &mut failures).await?;
        }
        output = with(engine, Engine::compile).await?;
    }
    Ok(Settled {
        output,
        blocked,
        failures,
    })
}

/// Fetches what `request` asks `engine` for, when it is a package (built in
/// or from Typst Universe), and gives it to the engine; why it couldn't be
/// had goes to `failures`. Other requests are left alone.
pub(crate) async fn fetch_package(
    engine: &Shared,
    request: Request,
    failures: &mut Vec<String>,
) -> Result<(), String> {
    if !matches!(request, Request::Package { .. }) {
        return Ok(());
    }
    resolve(engine, request, &HashSet::new(), &mut Vec::new(), failures).await
}

/// What tells two requests apart (the web app's `requestId`).
fn id(request: &Request) -> String {
    match request {
        Request::Package { spec } => format!("package:{spec}"),
        Request::Resource { kind, key, .. } => format!("resource:{kind}:{key}"),
        Request::Font { family } => format!("font:{family}"),
    }
}

async fn resolve(
    engine: &Shared,
    request: Request,
    allowed: &HashSet<String>,
    blocked: &mut Vec<String>,
    failures: &mut Vec<String>,
) -> Result<(), String> {
    match request {
        Request::Package { spec } => {
            // A package that can't be had leaves the document asking for it:
            // say why.
            if let Some(files) = crate::plugins::files(&spec) {
                let added = with(engine, move |e| add_plugin(e, &spec, files)).await?;
                if let Err(error) = added {
                    failures.push(error);
                }
                return Ok(());
            }
            let archive = if spec.starts_with("@local/") {
                let wanted = spec.clone();
                blocking(move || crate::library::local_archive(&wanted))
                    .await
                    .map_err(|e| e.to_string())
                    .and_then(|found| found)
                    .and_then(|found| {
                        found
                            .map(Arc::new)
                            .ok_or_else(|| format!("package {spec} isn't in the workspace's library"))
                    })
            } else {
                package(&spec).await
            };
            let added = match archive {
                Ok(archive) => {
                    let unreadable = spec.clone();
                    let added = with(engine, move |e| {
                        e.world
                            .add_package_archive(&spec, &archive)
                            .map(drop)
                            .map_err(|error| format!("package {spec}: {error}"))
                    })
                    .await?;
                    if added.is_err() {
                        // A broken download isn't kept: the next compile fetches it again.
                        forget_one(&unreadable);
                    }
                    added
                }
                Err(error) => Err(error),
            };
            if let Err(error) = added {
                failures.push(error);
            }
        }
        Request::Resource {
            kind,
            key,
            descriptor,
        } => {
            let response = resource(&kind, &descriptor, allowed, blocked).await;
            with(engine, move |e| {
                e.world.resolve_resource(&kind, &key, response)
            })
            .await?;
        }
        Request::Font { family } => {
            // Mycel's font store first, as the web and desktop apps do.
            let wanted = family.clone();
            let stored = blocking(move || crate::fontstore::fonts(&wanted))
                .await
                .map_err(|e| e.to_string())?;
            if let Some(fonts) = stored {
                with(engine, move |e| {
                    for file in &fonts.files {
                        e.world.add_font(file.clone());
                    }
                    if let Some(target) = &fonts.alias {
                        e.world.alias_family(&family, target);
                    }
                })
                .await?;
                return Ok(());
            }
            // The warning stays when no engine font is the stand-in.
            if let Some(target) = stand_in(&family) {
                with(engine, move |e| e.world.alias_family(&family, target)).await?;
            }
        }
    }
    Ok(())
}

/// The families templates name that Mycel can't ship, each with the free
/// family drawn in its place: `scripts/font-store.ts`'s aliases (the web
/// app's font store `index.json`), lowercase. They help only where an
/// engine has the stand-in (installed on the system or in the library).
const STAND_INS: &[(&str, &[&str])] = &[
    (
        "tex gyre termes",
        &["times new roman", "times", "tinos", "liberation serif", "nimbus roman", "nimbus roman no9 l", "nimbusromno9l"],
    ),
    ("source sans 3", &["source sans pro"]),
    ("source serif 4", &["source serif pro"]),
    ("inconsolatazi4", &["inconsolata"]),
    (
        "tex gyre heros",
        &["arial", "helvetica", "helvetica neue", "liberation sans", "arimo", "nimbus sans", "nimbus sans l"],
    ),
    (
        "tex gyre cursor",
        &["courier new", "courier", "liberation mono", "cousine", "nimbus mono", "nimbus mono ps"],
    ),
    ("tex gyre pagella", &["palatino", "palatino linotype", "book antiqua", "urw palladio l"]),
    ("tex gyre bonum", &["bookman", "bookman old style", "itc bookman"]),
    ("tex gyre schola", &["century schoolbook", "new century schoolbook"]),
    ("tex gyre adventor", &["avant garde", "itc avant garde gothic"]),
    ("tex gyre chorus", &["zapf chancery", "itc zapf chancery"]),
    (
        "dejavu sans mono",
        &[
            "consolas",
            "menlo",
            "monaco",
            "sf mono",
            "lucida console",
            "andale mono",
            "jetbrains mono",
            "fira code",
            "cascadia code",
            "cascadia mono",
            "source code pro",
        ],
    ),
    ("libertinus serif", &["linux libertine", "linux libertine o"]),
    ("new computer modern", &["latin modern roman", "lmroman10", "cmu serif", "computer modern"]),
];

/// The family that stands in for `family` (any case), if any.
fn stand_in(family: &str) -> Option<&'static str> {
    let family = family.to_lowercase();
    STAND_INS
        .iter()
        .find(|(_, names)| names.contains(&family.as_str()))
        .map(|(target, _)| *target)
}

/// The archives downloaded this run, by spec.
fn downloaded() -> &'static Mutex<HashMap<String, Arc<Vec<u8>>>> {
    static PACKAGES: OnceLock<Mutex<HashMap<String, Arc<Vec<u8>>>>> = OnceLock::new();
    PACKAGES.get_or_init(Default::default)
}

/// The folder Universe packages are kept in across restarts, once known.
static PACKAGE_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Keeps Universe packages in `data_dir`'s `packages/` from now on.
pub(crate) fn keep_packages_in(data_dir: &Path) {
    // Set once per run: the app's data folder doesn't move.
    let _ = PACKAGE_DIR.set(data_dir.join("packages"));
}

/// Where package `spec` is kept under `dir`: `<namespace>/<name>-<version>.tar.gz`,
/// from the parsed spec (never the raw string, so no path can climb out).
fn kept_path(dir: &Path, spec: &str) -> Option<PathBuf> {
    let spec = typst_syntax::package::PackageSpec::from_str(spec).ok()?;
    (spec.namespace != "local").then(|| {
        dir.join(spec.namespace.as_str())
            .join(format!("{}-{}.tar.gz", spec.name, spec.version))
    })
}

/// A package kept on disk: its spec and its archive's size in bytes.
pub(crate) fn kept(data_dir: &Path) -> Vec<(String, u64)> {
    let dir = data_dir.join("packages");
    let mut found = Vec::new();
    let Ok(namespaces) = std::fs::read_dir(&dir) else {
        return found;
    };
    for namespace in namespaces.flatten() {
        let Ok(files) = std::fs::read_dir(namespace.path()) else {
            continue;
        };
        let space = namespace.file_name().to_string_lossy().into_owned();
        for file in files.flatten() {
            let name = file.file_name().to_string_lossy().into_owned();
            // `name-1.2.3.tar.gz`: the version is after the last `-`.
            let Some((name, version)) = name.strip_suffix(".tar.gz").and_then(|stem| stem.rsplit_once('-')) else {
                continue;
            };
            let size = file.metadata().map_or(0, |m| m.len());
            found.push((format!("@{space}/{name}:{version}"), size));
        }
    }
    found.sort();
    found
}

/// Deletes the packages kept on disk and those downloaded this run; the
/// engines keep the ones they have.
pub(crate) fn forget_kept(data_dir: &Path) -> Result<(), String> {
    downloaded().lock().unwrap_or_else(PoisonError::into_inner).clear();
    let dir = data_dir.join("packages");
    match std::fs::remove_dir_all(&dir) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("{}: {e}", dir.display())),
        _ => Ok(()),
    }
}

/// Forgets package `spec`'s archive, on disk and for this run.
fn forget_one(spec: &str) {
    downloaded().lock().unwrap_or_else(PoisonError::into_inner).remove(spec);
    if let Some(path) = PACKAGE_DIR.get().and_then(|dir| kept_path(dir, spec)) {
        // Gone already is fine.
        let _ = std::fs::remove_file(path);
    }
}

/// Package `spec`'s archive: downloaded once per run, and kept on disk
/// across runs. A kept archive that isn't a gzip stream is fetched again.
async fn package(spec: &str) -> Result<Arc<Vec<u8>>, String> {
    if let Some(archive) = downloaded()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(spec)
    {
        return Ok(Arc::clone(archive));
    }
    let path = PACKAGE_DIR.get().and_then(|dir| kept_path(dir, spec));
    let kept = match path.clone() {
        Some(path) => blocking(move || std::fs::read(path).ok())
            .await
            .ok()
            .flatten()
            .filter(|bytes| bytes.starts_with(&[0x1f, 0x8b])),
        None => None,
    };
    let archive = match kept {
        Some(bytes) => Arc::new(bytes),
        None => {
            let url = universe_url(spec).ok_or_else(|| format!("invalid package spec: {spec}"))?;
            let response = fetch(HttpRequest::get(url))
                .await
                .map_err(|e| format!("package {spec} couldn't be downloaded: {e}"))?;
            if !response.ok() {
                return Err(format!("package {spec}: HTTP {}", response.status()));
            }
            let archive = Arc::new(response.body);
            if let Some(path) = path {
                let bytes = Arc::clone(&archive);
                // A package that can't be kept is still used this run.
                if let Ok(Err(e)) = blocking(move || keep(&path, &bytes)).await {
                    log::warn!("package {spec} couldn't be kept on disk: {e}");
                }
            }
            archive
        }
    };
    downloaded()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(spec.to_owned(), Arc::clone(&archive));
    Ok(archive)
}

/// Writes `bytes` to `path` whole or not at all: a temporary file beside
/// it, renamed over it.
fn keep(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("no folder")?;
    std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let temporary = path.with_extension("part");
    std::fs::write(&temporary, bytes).map_err(|e| format!("{}: {e}", temporary.display()))?;
    std::fs::rename(&temporary, path).map_err(|e| format!("{}: {e}", path.display()))
}

/// Where Typst Universe keeps package `spec` (`@preview/cetz:0.4.0`).
fn universe_url(spec: &str) -> Option<String> {
    let (namespace, rest) = spec.strip_prefix('@')?.split_once('/')?;
    let (name, version) = rest.split_once(':')?;
    // `@local` packages come from the workspace's library, never the network.
    (namespace != "local")
        .then(|| format!("https://packages.typst.org/{namespace}/{name}-{version}.tar.gz"))
}

/// A document's `request()`: an `http` one to an allowed host.
async fn resource(
    kind: &str,
    descriptor: &Value,
    allowed: &HashSet<String>,
    blocked: &mut Vec<String>,
) -> ResourceResponse {
    let error = |message: String| ResourceResponse::Error { message };
    if kind != "http" {
        return error(format!("unsupported resource kind: {kind}"));
    }
    let url = descriptor
        .get("url")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let Some(host) = host_of(url) else {
        return error(format!("not a URL: {url}"));
    };
    if !allowed.contains(&host) {
        if !blocked.contains(&host) {
            blocked.push(host.clone());
        }
        return error(format!("{host} isn't allowed in this workspace"));
    }
    let method = descriptor
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or("GET");
    let mut request = HttpRequest::new(method.to_ascii_uppercase(), url);
    if let Some(headers) = descriptor.get("headers").and_then(Value::as_object) {
        for (name, value) in headers {
            if let Some(value) = value.as_str() {
                request = request.header(name, value);
            }
        }
    }
    match fetch(request).await {
        Ok(response) => ResourceResponse::Ok {
            code: response.status(),
            content_type: response
                .header("content-type")
                .unwrap_or_default()
                .to_owned(),
            body: response.body,
        },
        Err(e) => error(format!("couldn't fetch {url}: {e}")),
    }
}

/// The lowercase host of an `http(s)` URL.
fn host_of(url: &str) -> Option<String> {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))?;
    let authority = rest.split(['/', '?', '#']).next()?;
    let host = authority.rsplit('@').next()?;
    let host = match host.strip_prefix('[') {
        Some(v6) => v6.split(']').next()?,
        None => host.split(':').next()?,
    };
    (!host.is_empty()).then(|| host.to_ascii_lowercase())
}

/// Give the engine built-in plugin `spec` from its files.
fn add_plugin(e: &mut Engine, spec: &str, files: Vec<(String, Vec<u8>)>) -> Result<(), String> {
    for (path, data) in files {
        e.world
            .add_package_file(spec, &path, data)
            .map_err(|error| format!("package {spec}: {error}"))?;
    }
    Ok(())
}

/// The hosts documents may fetch from: those the built-in plugins' manifests
/// allow (every version's, as the web app's catalog lists them), and those
/// the open workspace granted (its installed plugins' and allowed hosts).
async fn allowed_hosts(engine: &Shared) -> Result<HashSet<String>, String> {
    with(engine, |e| {
        crate::plugins::specs()
            .iter()
            .filter_map(|spec| {
                if !e.world.has_package(spec) {
                    add_plugin(e, spec, crate::plugins::files(spec)?).ok()?;
                }
                e.plugin_manifest(spec).ok()
            })
            .flat_map(|m| m.permissions.http)
            .map(|h| h.to_ascii_lowercase())
            .chain(crate::library::granted())
            .collect()
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn universe_url_names_the_archive_of_a_spec() {
        assert_eq!(
            universe_url("@preview/cetz:0.4.0").as_deref(),
            Some("https://packages.typst.org/preview/cetz-0.4.0.tar.gz")
        );
        assert_eq!(universe_url("@local/mine:1.0.0"), None);
        assert_eq!(universe_url("cetz"), None);
    }

    #[test]
    fn a_kept_package_should_live_under_its_parsed_spec_and_local_ones_nowhere() {
        let dir = Path::new("/data/packages");
        assert_eq!(
            kept_path(dir, "@preview/cetz:0.4.0"),
            Some(dir.join("preview/cetz-0.4.0.tar.gz"))
        );
        assert_eq!(kept_path(dir, "@preview/../x:0.1.0"), None);
        assert_eq!(kept_path(dir, "@local/mine:1.0.0"), None);
    }

    #[test]
    fn kept_packages_should_be_listed_by_spec_with_their_size() {
        let data = std::env::temp_dir().join(format!("mycel-kept-{}", std::process::id()));
        let path = kept_path(&data.join("packages"), "@preview/fancy-tiling:1.0.0").unwrap();
        keep(&path, b"12345").unwrap();
        let listed = kept(&data);
        forget_kept(&data).unwrap();
        assert_eq!(listed, [("@preview/fancy-tiling:1.0.0".to_owned(), 5)]);
        assert!(kept(&data).is_empty());
    }

    #[test]
    fn a_family_mycel_can_t_ship_should_have_its_stand_in() {
        assert_eq!(stand_in("Times New Roman"), Some("tex gyre termes"));
        assert_eq!(stand_in("Consolas"), Some("dejavu sans mono"));
        assert_eq!(stand_in("Inter"), None);
    }

    #[test]
    fn host_of_reads_the_host_alone() {
        assert_eq!(
            host_of("https://API.github.com/repos/x").as_deref(),
            Some("api.github.com")
        );
        assert_eq!(
            host_of("http://user:pw@example.com:8080/a").as_deref(),
            Some("example.com")
        );
        assert_eq!(host_of("https://[::1]:3000/").as_deref(), Some("::1"));
        assert_eq!(host_of("file:///etc/passwd"), None);
    }
}
