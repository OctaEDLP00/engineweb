//! CLI argument parsing (tsup-compatible subset).
//!
//! Supported surface (superset needed for drop-in use in this repo):
//! ```text
//! tsup-rs <entry...> [--format esm] [--dts] [--clean|--no-clean]
//!         [--out-dir <dir>] [--external <pkg>...] [--no-external]
//!         [--silent] [--no-fixed-extension]
//! ```

use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct Config {
    pub entries: Vec<PathBuf>,
    pub format: Format,
    pub dts: bool,
    pub clean: bool,
    pub out_dir: PathBuf,
    pub external: Vec<String>,
    pub no_external: bool,
    pub silent: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Esm,
}

#[derive(Debug)]
pub struct CliError(pub String);

impl std::fmt::Display for CliError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for CliError {}

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn usage() -> String {
    format!(
        "\
tsup-rs v{VERSION} — minimal tsup-compatible TS library bundler (Rust/oxc)

USAGE:
    tsup-rs <entry...> [OPTIONS]

ARGS:
    <entry...>    Entry files, e.g. index.ts (multiple entries supported)

OPTIONS:
    --format <esm>        Output format (only 'esm' is supported)
    --dts                 Emit bundled .d.ts via the local TypeScript compiler
    --clean               Remove <out-dir> before building (default)
    --no-clean            Keep <out-dir> contents before building
    --out-dir <dir>       Output directory (default: dist). Alias: --outDir
    --external <pkg>      Treat module as external (repeatable, comma-separated)
    --no-external         Do not auto-externalize package dependencies
    --silent              Suppress informational output
    --no-fixed-extension  Compatibility no-op (output is always <name>.js)
    -h, --help            Print this help
    -V, --version         Print version

EXAMPLES:
    tsup-rs index.ts --format esm --dts --clean
"
    )
}

pub fn parse(args: &[String]) -> Result<Config, CliError> {
    let err = |msg: &str| CliError(format!("error: {msg}"));
    let mut entries: Vec<PathBuf> = Vec::new();
    let mut format = Format::Esm;
    let mut format_seen = false;
    let mut dts = false;
    let mut clean = true;
    let mut out_dir = PathBuf::from("dist");
    let mut external: Vec<String> = Vec::new();
    let mut no_external = false;
    let mut silent = false;

    let mut i = 0;
    while i < args.len() {
        let a = args[i].as_str();
        let (flag, inline_val) = match a.split_once('=') {
            Some((f, v)) if f.starts_with("--") => (f, Some(v)),
            _ => (a, None),
        };
        let mut next_val = |flag: &str| -> Result<String, CliError> {
            if let Some(v) = inline_val {
                return Ok(v.to_string());
            }
            i += 1;
            args.get(i)
                .cloned()
                .ok_or_else(|| err(&format!("{flag} expects a value")))
        };
        match flag {
            "-h" | "--help" => return Err(CliError("__help".to_string())),
            "-V" | "--version" => return Err(CliError("__version".to_string())),
            "--format" => {
                let v = next_val("--format")?;
                format_seen = true;
                for part in v.split(',') {
                    match part.trim() {
                        "esm" | "es" | "module" => format = Format::Esm,
                        other => {
                            return Err(err(&format!(
                                "unsupported --format '{other}' (tsup-rs supports only 'esm')"
                            )));
                        }
                    }
                }
            }
            "--dts" => {
                dts = true;
            }
            "--clean" => clean = true,
            "--no-clean" => clean = false,
            "--out-dir" | "--outDir" => {
                out_dir = PathBuf::from(next_val(flag)?);
            }
            "--external" => {
                for part in next_val("--external")?.split(',') {
                    let p = part.trim();
                    if !p.is_empty() {
                        external.push(p.to_string());
                    }
                }
            }
            "--no-external" => no_external = true,
            "--silent" | "-s" => silent = true,
            // Accepted for drop-in compatibility with tsdown-based scripts:
            // our output is always `<entry-basename>.js`, so there is nothing to fix.
            "--no-fixed-extension" => {}
            f if f.starts_with('-') => return Err(err(&format!("unknown option '{f}'"))),
            _ => {
                if a.contains('*') {
                    return Err(err(&format!("glob entries are not supported: '{a}'")));
                }
                entries.push(PathBuf::from(a));
            }
        }
        i += 1;
    }

    if entries.is_empty() {
        return Err(err(
            "no entry specified (e.g. tsup-rs index.ts --format esm)",
        ));
    }
    let _ = format_seen;
    Ok(Config {
        entries,
        format,
        dts,
        clean,
        out_dir,
        external,
        no_external,
        silent,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn parses_repo_style_invocation() {
        let c = parse(&args(&["index.ts", "--format", "esm", "--dts", "--clean"])).unwrap();
        assert_eq!(c.entries, vec![PathBuf::from("index.ts")]);
        assert!(c.dts && c.clean);
        assert_eq!(c.out_dir, PathBuf::from("dist"));
    }

    #[test]
    fn parses_second_entry_invocation() {
        let c = parse(&args(&[
            "src/worker.ts",
            "--format",
            "esm",
            "--dts",
            "--out-dir",
            "dist",
            "--no-clean",
            "--no-fixed-extension",
        ]))
        .unwrap();
        assert!(!c.clean);
        assert!(c.dts);
    }

    #[test]
    fn rejects_non_esm_format() {
        assert!(parse(&args(&["index.ts", "--format", "cjs"])).is_err());
    }

    #[test]
    fn rejects_unknown_flags() {
        assert!(parse(&args(&["index.ts", "--watch"])).is_err());
    }

    #[test]
    fn splits_external_csv() {
        let c = parse(&args(&[
            "index.ts",
            "--external",
            "foo,bar",
            "--external",
            "baz",
        ]))
        .unwrap();
        assert_eq!(c.external, vec!["foo", "bar", "baz"]);
    }

    #[test]
    fn requires_entry() {
        assert!(parse(&args(&["--dts"])).is_err());
    }
}
