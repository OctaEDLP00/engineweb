//! `--dts`: emit declarations with the local TypeScript compiler, then bundle
//! the resulting `.d.ts` files with the same scope-hoisting pass.
//!
//! Delegating *declaration emit* to `tsc` mirrors what tsup does (it uses the
//! TS compiler via rollup-plugin-dts): only `tsc` understands the full type
//! system, so generated `.d.ts` is always correct. The Rust side handles
//! orchestration + `.d.ts` bundling.

use std::path::{Path, PathBuf};

use crate::bundle::{bundle, BundleError};
use crate::package::{find_tsc, find_tsconfig};
use crate::resolver::Mode;

#[derive(Debug)]
pub struct DtsError(pub String);

impl std::fmt::Display for DtsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for DtsError {}

impl From<BundleError> for DtsError {
    fn from(e: BundleError) -> Self {
        DtsError(e.0)
    }
}

/// Run `tsc` once for the whole package; returns the temp dir with `.d.ts`.
fn emit_declarations(cwd: &Path, entries: &[PathBuf]) -> Result<PathBuf, DtsError> {
    let tsc = find_tsc(cwd).ok_or_else(|| {
    DtsError(
      "cannot find the TypeScript compiler (looked for node_modules/.bin/tsc upwards and tsc on PATH). --dts needs tsc.".to_string(),
    )
  })?;
    let tmp = std::env::temp_dir().join(format!("tsup-rs-dts-{}", std::process::id()));
    if tmp.exists() {
        std::fs::remove_dir_all(&tmp)
            .map_err(|e| DtsError(format!("cannot clear {}: {e}", tmp.display())))?;
    }

    let mut cmd = std::process::Command::new(&tsc);
    if let Some(tsconfig) = entries
        .first()
        .and_then(|e| e.parent())
        .and_then(find_tsconfig)
        .or_else(|| find_tsconfig(cwd))
    {
        cmd.arg("-p").arg(&tsconfig);
    } else {
        for e in entries {
            cmd.arg(e);
        }
        cmd.arg("--target")
            .arg("esnext")
            .arg("--module")
            .arg("esnext")
            .arg("--moduleResolution")
            .arg("bundler")
            .arg("--strict")
            .arg("--skipLibCheck")
            .arg("--lib")
            .arg("esnext,dom,dom.iterable,webworker");
    }
    cmd.arg("--declaration")
        .arg("--emitDeclarationOnly")
        .arg("--outDir")
        .arg(&tmp)
        .arg("--sourceMap")
        .arg("false")
        .arg("--declarationMap")
        .arg("false")
        .arg("--pretty")
        .arg("false")
        .current_dir(cwd);

    let out = cmd
        .output()
        .map_err(|e| DtsError(format!("failed to run {}: {e}", tsc.display())))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        let stdout = String::from_utf8_lossy(&out.stdout);
        return Err(DtsError(format!(
            "tsc --declaration failed:\n{stdout}\n{stderr}"
        )));
    }
    Ok(tmp)
}

/// Map a source entry to its emitted `.d.ts` inside `tmp`.
/// Entries live under the package dir (tsconfig dir); tsc mirrors that layout.
fn entry_dts(entry: &Path, tmp: &Path, pkg_dir: &Path) -> Result<PathBuf, DtsError> {
    let rel = entry.strip_prefix(pkg_dir).map_err(|_| {
        DtsError(format!(
            "entry {} is outside package dir {}",
            entry.display(),
            pkg_dir.display()
        ))
    })?;
    let mut out = tmp.join(rel);
    out.set_extension("d.ts");
    if !out.is_file() {
        return Err(DtsError(format!(
            "tsc did not emit {} for entry {}",
            out.display(),
            entry.display()
        )));
    }
    Ok(out)
}

pub struct DtsOutput {
    pub out_name: String,
    pub code: String,
}

/// Bundle `.d.ts` for every entry. `pkg_dir` anchors the tsc output layout.
pub fn bundle_dts(
    cwd: &Path,
    entries: &[PathBuf],
    pkg_dir: &Path,
    externals: &[String],
) -> Result<Vec<DtsOutput>, DtsError> {
    let tmp = emit_declarations(cwd, entries)?;
    let mut out = Vec::new();
    for entry in entries {
        let dts_entry = entry_dts(entry, &tmp, pkg_dir)?;
        let b = bundle(&dts_entry, Mode::Dts, externals)?;
        out.push(DtsOutput {
            out_name: b.out_name,
            code: b.code,
        });
    }
    std::fs::remove_dir_all(&tmp).ok();
    Ok(out)
}
