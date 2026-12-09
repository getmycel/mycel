//! What a compile asks for, fetched: the web app's settle loop
//! (`packages/engine` `compileSettled`, its `appFetcher`) in Rust. A
//! compile reports what it lacks; this fetches it, gives it to the engine
//! and compiles again, until nothing new is asked for.
//!
//! - Packages come from Typst Universe, kept for the run and shared by
//!   every engine.
//! - `request()`s (`http`) go only to allowed hosts: those the built-in
//!   plugins' manifests name and those the open workspace granted
//!   (`library.rs`). Any other is answered with an error and reported, so
//!   the app can ask.
//! - Fonts a document names are not fetched: the desktop engine has the
//!   system's.

use std::collections::{HashMap, HashSet};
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
            let added = match package(&spec).await {
                Ok(archive) => {
                    with(engine, move |e| {
                        e.world
                            .add_package_archive(&spec, &archive)
                            .map(drop)
                            .map_err(|error| format!("package {spec}: {error}"))
                    })
                    .await?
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
        Request::Font { .. } => {}
    }
    Ok(())
}

/// Package `spec`'s archive, downloaded once per run.
async fn package(spec: &str) -> Result<Arc<Vec<u8>>, String> {
    static PACKAGES: OnceLock<Mutex<HashMap<String, Arc<Vec<u8>>>>> = OnceLock::new();
    let packages = PACKAGES.get_or_init(Default::default);
    if let Some(archive) = packages
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(spec)
    {
        return Ok(Arc::clone(archive));
    }
    let url = universe_url(spec).ok_or_else(|| format!("invalid package spec: {spec}"))?;
    let response = fetch(HttpRequest::get(url))
        .await
        .map_err(|e| format!("package {spec} couldn't be downloaded: {e}"))?;
    if !response.ok() {
        return Err(format!("package {spec}: HTTP {}", response.status()));
    }
    let archive = Arc::new(response.body);
    packages
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .insert(spec.to_owned(), Arc::clone(&archive));
    Ok(archive)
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
