//! Nearest `package.json` discovery + default externals.
//!
//! Like tsup, dependencies and peerDependencies are treated as external by
//! default (unless `--no-external` is passed).

use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Default)]
pub struct PackageInfo {
    pub dir: PathBuf,
    pub name: Option<String>,
    pub dependencies: Vec<String>,
    pub peer_dependencies: Vec<String>,
}

impl PackageInfo {
    pub fn default_externals(&self) -> Vec<String> {
        let mut out = self.dependencies.clone();
        out.extend(self.peer_dependencies.clone());
        out.sort();
        out.dedup();
        out
    }
}

fn dep_keys(v: &serde_json::Value, field: &str) -> Vec<String> {
    v.get(field)
        .and_then(|d| d.as_object())
        .map(|m| m.keys().cloned().collect())
        .unwrap_or_default()
}

/// Walk up from `cwd` looking for `package.json`. Returns `None` when there is
/// none (bundling still works; there are just no auto-externals and `--dts`
/// falls back to explicit tsc flags).
pub fn find_package(cwd: &Path) -> Option<PackageInfo> {
    let mut dir = Some(cwd);
    while let Some(d) = dir {
        let candidate = d.join("package.json");
        if candidate.is_file() {
            let text = std::fs::read_to_string(&candidate).ok()?;
            let v: serde_json::Value = serde_json::from_str(&text).ok()?;
            return Some(PackageInfo {
                dir: d.to_path_buf(),
                name: v
                    .get("name")
                    .and_then(|n| n.as_str())
                    .map(|s| s.to_string()),
                dependencies: dep_keys(&v, "dependencies"),
                peer_dependencies: dep_keys(&v, "peerDependencies"),
            });
        }
        dir = d.parent();
    }
    None
}

/// Locate the TypeScript compiler: nearest `node_modules/.bin/tsc` walking up
/// from `cwd`, falling back to `tsc` on PATH.
pub fn find_tsc(cwd: &Path) -> Option<PathBuf> {
    let mut dir = Some(cwd);
    while let Some(d) = dir {
        let candidate = d.join("node_modules").join(".bin").join("tsc");
        if candidate.is_file() {
            return Some(candidate);
        }
        dir = d.parent();
    }
    if which_tsc_on_path() {
        return Some(PathBuf::from("tsc"));
    }
    None
}

fn which_tsc_on_path() -> bool {
    std::env::var_os("PATH").is_some_and(|paths| {
        std::env::split_paths(&paths).any(|p| {
            p.join("tsc").is_file() || p.join("tsc.cmd").is_file() || p.join("tsc.exe").is_file()
        })
    })
}

/// Nearest `tsconfig.json` walking up from `start` (used for `--dts`).
pub fn find_tsconfig(start: &Path) -> Option<PathBuf> {
    let mut dir = Some(start);
    while let Some(d) = dir {
        let candidate = d.join("tsconfig.json");
        if candidate.is_file() {
            return Some(candidate);
        }
        dir = d.parent();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_engineweb_package() {
        let cwd = Path::new("/home/octa/Escritorio/Dev/engineweb/packages/signal-ecs");
        let pkg = find_package(cwd).expect("package.json must exist");
        assert_eq!(pkg.name.as_deref(), Some("@engineweb/signal-ecs"));
        assert!(pkg.default_externals().is_empty());
    }
}
