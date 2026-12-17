//! Module specifier resolution.
//!
//! Relative specifiers (starting with `.`) resolve to files on disk with
//! TypeScript-aware probing:
//!
//! - `./x.js` -> `./x.ts`, `./x.tsx` (verbatimModuleSyntax-style imports), then
//!   `./x.js` itself (plain JS passthrough)
//! - `./x` -> `./x`, `./x.ts`, `./x.tsx`, `./x/index.ts`
//! - `./dir` -> `./dir/index.ts`
//!
//! In `--dts` mode the same probing targets declaration files (`.d.ts`).
//! Anything else (bare imports, `node:` builtins) is external or an error.

use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Js,
    Dts,
}

#[derive(Debug)]
pub struct ResolveError(pub String);

impl std::fmt::Display for ResolveError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for ResolveError {}

pub fn is_relative(spec: &str) -> bool {
    spec.starts_with("./") || spec.starts_with("../") || spec == "." || spec == ".."
}

pub fn is_builtin(spec: &str) -> bool {
    spec == "node:test"
        || spec.starts_with("node:")
        || matches!(
            spec,
            "fs" | "path"
                | "os"
                | "util"
                | "events"
                | "stream"
                | "worker_threads"
                | "assert"
                | "buffer"
                | "crypto"
                | "child_process"
                | "module"
                | "url"
                | "perf_hooks"
                | "test"
        )
}

/// Resolve a relative `spec` imported from `importer` to a canonical file path.
pub fn resolve_relative(importer: &Path, spec: &str, mode: Mode) -> Result<PathBuf, ResolveError> {
    let base = importer
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join(spec);
    let mut candidates: Vec<PathBuf> = Vec::new();
    let s = spec;

    // `import type` targets live in the same graph; `.js` suffix maps to sources.
    let stem = s.strip_suffix(".js").or_else(|| s.strip_suffix(".mjs"));
    if let Some(stripped) = stem {
        let b = importer
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join(stripped);
        match mode {
            Mode::Js => {
                candidates.push(b.with_extension("ts"));
                candidates.push(b.with_extension("tsx"));
                candidates.push(b.with_extension("mts"));
                candidates.push(base.clone());
            }
            Mode::Dts => {
                candidates.push(b.with_extension("d.ts"));
                candidates.push(b.with_extension("ts"));
                candidates.push(base.clone());
            }
        }
    } else if s.ends_with(".ts") || s.ends_with(".tsx") || s.ends_with(".d.ts") {
        candidates.push(base.clone());
    } else {
        match mode {
            Mode::Js => {
                candidates.push(base.clone());
                candidates.push(base.with_extension("ts"));
                candidates.push(base.with_extension("tsx"));
                candidates.push(base.join("index.ts"));
                candidates.push(base.with_extension("js"));
            }
            Mode::Dts => {
                candidates.push(base.with_extension("d.ts"));
                candidates.push(base.clone());
                candidates.push(base.join("index.d.ts"));
            }
        }
    }

    for c in candidates {
        if c.is_file() {
            return std::fs::canonicalize(&c)
                .map_err(|e| ResolveError(format!("cannot canonicalize {}: {e}", c.display())));
        }
    }
    Err(ResolveError(format!(
        "cannot resolve '{spec}' from {}",
        importer.display()
    )))
}

/// Output file stem for an entry: `index.ts` -> `index`, `index.d.ts` -> `index`.
pub fn entry_stem(entry: &Path) -> String {
    let name = entry
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("index");
    let name = name.strip_suffix(".d.ts").unwrap_or(name);
    match name.rsplit_once('.') {
        Some((stem, _)) => stem.to_string(),
        None => name.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entry_stem_cases() {
        assert_eq!(entry_stem(Path::new("index.ts")), "index");
        assert_eq!(entry_stem(Path::new("src/worker.ts")), "worker");
        assert_eq!(entry_stem(Path::new("index.d.ts")), "index");
    }

    #[test]
    fn resolves_repo_style_specifiers() {
        let importer =
            Path::new("/home/octa/Escritorio/Dev/engineweb/packages/signal-ecs/index.ts");
        let r = resolve_relative(importer, "./src/World.js", Mode::Js).unwrap();
        assert!(r.ends_with("packages/signal-ecs/src/World.ts"), "{r:?}");
        let r2 = resolve_relative(importer, "./src/types/index.js", Mode::Js).unwrap();
        assert!(
            r2.ends_with("packages/signal-ecs/src/types/index.ts"),
            "{r2:?}"
        );
    }

    #[test]
    fn fails_on_missing() {
        let importer =
            Path::new("/home/octa/Escritorio/Dev/engineweb/packages/signal-ecs/index.ts");
        assert!(resolve_relative(importer, "./does-not-exist.js", Mode::Js).is_err());
    }
}
