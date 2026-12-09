//! What packages hold, asked of an engine after fetching what it lacks: a
//! package's functions, a plugin's manifest, a template's starter. The
//! Tauri app's `engine_package_functions`, `engine_plugin_manifest`,
//! `engine_template_starter` and `engine_template_file`, each run until the
//! engine stops asking for packages, as the web app's `MycelEngine` settles
//! them.
//!
//! Questions about a package alone (a plugin's manifest, a template) go to
//! one engine kept for them, [`LOOKUP_ENGINE`]: the packages it fetched stay
//! loaded for the next question.

use std::collections::HashSet;
use std::sync::Arc;

use mycel_world::{Engine, Request};
use nsh_core::prelude::*;

/// The engine that answers questions about packages alone; app engines are
/// numbered from 1 up.
pub(crate) const LOOKUP_ENGINE: u32 = u32::MAX;

/// As many rounds as a compile settles in: a package can import another.
const MAX_ROUNDS: usize = 50;

/// Asks `question` of engine `engine_id` until it names no package it
/// lacks, fetching each one it names; the last answer is returned.
/// `requests` reads what an answer asks for.
pub(crate) async fn settled<T: Send + 'static>(
    engine_id: u32,
    question: impl Fn(&mut Engine) -> Result<T, String> + Send + Sync + 'static,
    requests: impl Fn(&T) -> Vec<Request>,
) -> Result<T, String> {
    let engine = crate::engine(engine_id);
    let question = Arc::new(question);
    let mut asked = HashSet::new();
    let mut failures = Vec::new();
    for _ in 0..MAX_ROUNDS {
        let question = Arc::clone(&question);
        let answer = crate::settle::with(&engine, move |e| question(e)).await??;
        let fresh: Vec<Request> = requests(&answer)
            .into_iter()
            .filter(|r| matches!(r, Request::Package { .. }))
            .filter(|r| asked.insert(format!("{r:?}")))
            .collect();
        if fresh.is_empty() {
            // Still asking for what couldn't be had: say why.
            if !failures.is_empty() && !requests(&answer).is_empty() {
                return Err(failures.join("; "));
            }
            return Ok(answer);
        }
        for request in fresh {
            crate::settle::fetch_package(&engine, request, &mut failures).await?;
        }
    }
    Err("the package kept asking for more packages".into())
}

/// How a parameter is passed: `"positional"`, `"named"` or `"variadic"`.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct ParamDoc {
    /// `null` for a destructuring pattern or an anonymous sink.
    pub name: Option<String>,
    pub kind: String,
    /// The default as Typst code, when there is one.
    pub default: Option<String>,
}

/// A function a package exports.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct FunctionInfo {
    pub name: String,
    /// Its `///` doc comment, when it has one.
    pub docs: Option<String>,
    pub params: Vec<ParamDoc>,
    /// Defined elsewhere and only passed on.
    pub reexported: bool,
}

impl From<mycel_world::FunctionInfo> for FunctionInfo {
    fn from(info: mycel_world::FunctionInfo) -> Self {
        Self {
            name: info.name,
            docs: info.docs,
            params: info
                .params
                .into_iter()
                .map(|param| ParamDoc {
                    name: param.name,
                    kind: match param.kind {
                        mycel_world::ParamKind::Positional => "positional",
                        mycel_world::ParamKind::Named => "named",
                        mycel_world::ParamKind::Variadic => "variadic",
                    }
                    .into(),
                    default: param.default,
                })
                .collect(),
            reexported: info.reexported,
        }
    }
}

/// An argument a plugin command fills in.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PluginCommandArg {
    pub name: String,
    /// `string`, `number`, `bool` or `content`.
    pub kind: String,
    /// Passed by position rather than by name.
    pub positional: bool,
    pub placeholder: Option<String>,
}

/// A slash command a plugin adds.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PluginCommand {
    pub name: String,
    pub label: String,
    pub description: Option<String>,
    /// The package function it inserts a call to.
    pub call: String,
    pub args: Vec<PluginCommandArg>,
}

/// A plugin as its `[tool.mycel]` manifest describes it.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct PluginManifest {
    /// The package, e.g. `@mycel/github-card:0.1.0`.
    pub spec: String,
    pub description: Option<String>,
    /// The hosts it fetches from with `request()`.
    pub http: Vec<String>,
    pub commands: Vec<PluginCommand>,
}

impl From<mycel_world::PluginManifest> for PluginManifest {
    fn from(manifest: mycel_world::PluginManifest) -> Self {
        Self {
            spec: manifest.spec,
            description: manifest.description,
            http: manifest.permissions.http,
            commands: manifest
                .commands
                .into_iter()
                .map(|command| PluginCommand {
                    name: command.name,
                    label: command.label,
                    description: command.description,
                    call: command.call,
                    args: command
                        .args
                        .into_iter()
                        .map(|arg| PluginCommandArg {
                            name: arg.name,
                            kind: arg.kind,
                            positional: arg.positional,
                            placeholder: arg.placeholder,
                        })
                        .collect(),
                })
                .collect(),
        }
    }
}

/// A file of a template's directory.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct TemplateFile {
    /// Relative to the template directory.
    pub path: String,
    pub data: Vec<u8>,
}

/// One of a template package's starters.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct TemplateChoice {
    pub name: String,
    /// Its main file, relative to the template directory.
    pub entrypoint: String,
    /// The package's path of its thumbnail, when it has its own.
    pub thumbnail: Option<String>,
}

/// A template's starter files.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct TemplateStarter {
    /// The main file, relative to the template directory.
    pub entrypoint: String,
    /// Its Typst source.
    pub source: String,
    /// The template directory's other files.
    pub files: Vec<TemplateFile>,
    /// The package's starters when it has more than one; empty otherwise.
    pub starters: Vec<TemplateChoice>,
}

/// `starter` with its files read from `engine`.
pub(crate) fn template_starter(
    engine: &Engine,
    spec: &str,
    starter: mycel_world::TemplateStarter,
) -> TemplateStarter {
    TemplateStarter {
        files: starter
            .files
            .iter()
            .filter_map(|path| {
                Some(TemplateFile {
                    path: path.clone(),
                    data: engine.template_file(spec, path)?,
                })
            })
            .collect(),
        entrypoint: starter.entrypoint,
        source: starter.source,
        starters: starter
            .starters
            .into_iter()
            .map(|choice| TemplateChoice {
                name: choice.name,
                entrypoint: choice.entrypoint,
                thumbnail: choice.thumbnail,
            })
            .collect(),
    }
}

/// The newest version of each plugin built into the app (`core/plugins`).
pub(crate) fn newest_builtin_specs() -> Vec<String> {
    let mut newest: Vec<(String, Vec<u64>, String)> = Vec::new();
    for spec in crate::plugins::specs() {
        let Some((name, version)) = spec.rsplit_once(':') else {
            continue;
        };
        let parsed: Vec<u64> = version.split('.').filter_map(|n| n.parse().ok()).collect();
        match newest.iter_mut().find(|(n, _, _)| n == name) {
            Some(entry) if entry.1 < parsed => *entry = (name.to_owned(), parsed, spec.clone()),
            Some(_) => {}
            None => newest.push((name.to_owned(), parsed, spec.clone())),
        }
    }
    let mut specs: Vec<String> = newest.into_iter().map(|(_, _, spec)| spec).collect();
    specs.sort();
    specs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_newest_version_of_a_built_in_plugin_should_be_offered() {
        let specs = newest_builtin_specs();
        assert!(specs.contains(&"@mycel/github-card:0.2.0".to_owned()), "{specs:?}");
        assert!(!specs.contains(&"@mycel/github-card:0.1.0".to_owned()), "{specs:?}");
    }

    #[test]
    fn a_built_in_plugin_s_manifest_should_carry_its_commands_and_hosts() {
        let mut engine = Engine::new();
        let spec = "@mycel/github-card:0.2.0";
        for (path, data) in crate::plugins::files(spec).unwrap() {
            engine.world.add_package_file(spec, &path, data).unwrap();
        }
        let manifest = PluginManifest::from(engine.plugin_manifest(spec).unwrap());
        assert!(manifest.http.contains(&"api.github.com".to_owned()), "{manifest:?}");
        assert!(!manifest.commands.is_empty());
    }
}
