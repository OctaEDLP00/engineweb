//! tsup-rs: minimal tsup-compatible TypeScript library bundler in Rust.
//!
//! Bundles each entry (`index.ts`, `src/worker.ts`, …) into a single ESM file
//! plus an optional bundled `.d.ts`, using oxc for parsing/transforms and the
//! local `tsc` for declaration emit.

mod bundle;
mod cli;
mod dts;
mod package;
mod resolver;

use std::path::PathBuf;

use cli::{CliError, Config};
use resolver::Mode;

fn fail(msg: String) -> ! {
    eprintln!("tsup-rs: error: {msg}");
    std::process::exit(1);
}

fn run(config: &Config, cwd: &std::path::Path) -> Result<(), String> {
    let log = |msg: &str| {
        if !config.silent {
            println!("{msg}");
        }
    };
    if !config.silent {
        println!("tsup-rs v{} (oxc-powered, esm+dts subset)", cli::VERSION);
    }

    // Resolve entries to absolute paths.
    let mut entries: Vec<PathBuf> = Vec::new();
    for e in &config.entries {
        let abs = if e.is_absolute() {
            e.clone()
        } else {
            cwd.join(e)
        };
        let canon =
            std::fs::canonicalize(&abs).map_err(|_| format!("entry not found: {}", e.display()))?;
        entries.push(canon);
    }

    // Externals: package deps (unless --no-external) + explicit --external.
    let pkg = package::find_package(cwd);
    let pkg_dir = pkg
        .as_ref()
        .map(|p| p.dir.clone())
        .unwrap_or_else(|| cwd.to_path_buf());
    let mut externals: Vec<String> = if config.no_external {
        Vec::new()
    } else {
        pkg.as_ref()
            .map(|p| p.default_externals())
            .unwrap_or_default()
    };
    externals.extend(config.external.iter().cloned());
    externals.sort();
    externals.dedup();
    if !config.silent {
        if let Some(name) = pkg.as_ref().and_then(|p| p.name.clone()) {
            println!("package {name}");
        }
        if !externals.is_empty() {
            println!("externals: {}", externals.join(", "));
        }
    }

    // Output dir (created on demand; cleaned once unless --no-clean).
    let out_dir = if config.out_dir.is_absolute() {
        config.out_dir.clone()
    } else {
        cwd.join(&config.out_dir)
    };
    {
        let cwd_canon = std::fs::canonicalize(cwd).unwrap_or_else(|_| cwd.to_path_buf());
        if out_dir == cwd_canon
            || out_dir == std::path::Path::new("/")
            || out_dir.as_os_str().is_empty()
        {
            return Err(format!(
                "refusing to clean output dir {}",
                out_dir.display()
            ));
        }
    }
    if config.clean && out_dir.exists() {
        std::fs::remove_dir_all(&out_dir)
            .map_err(|e| format!("cannot clean {}: {e}", out_dir.display()))?;
    }
    std::fs::create_dir_all(&out_dir)
        .map_err(|e| format!("cannot create {}: {e}", out_dir.display()))?;

    // Guard against two entries producing the same output file.
    {
        let mut seen = std::collections::BTreeSet::new();
        for e in &entries {
            let stem = resolver::entry_stem(e);
            if !seen.insert(format!("{stem}.js")) {
                return Err(format!("two entries would both emit {stem}.js"));
            }
        }
    }

    let started = std::time::Instant::now();
    let mut js_outputs: Vec<(String, String)> = Vec::new();
    for entry in &entries {
        let b = bundle::bundle(entry, Mode::Js, &externals).map_err(|e| e.0)?;
        let dest = out_dir.join(&b.out_name);
        std::fs::write(&dest, &b.code)
            .map_err(|e| format!("cannot write {}: {e}", dest.display()))?;
        log(&format!("ESM {} {} bytes", dest.display(), b.code.len()));
        js_outputs.push((b.out_name, b.code));
    }

    if config.dts {
        let dts_out = dts::bundle_dts(cwd, &entries, &pkg_dir, &externals).map_err(|e| e.0)?;
        for d in dts_out {
            let dest = out_dir.join(&d.out_name);
            std::fs::write(&dest, &d.code)
                .map_err(|e| format!("cannot write {}: {e}", dest.display()))?;
            log(&format!("DTS {} {} bytes", dest.display(), d.code.len()));
        }
    }

    log(&format!(
        "Build success in {}ms",
        started.elapsed().as_millis()
    ));
    Ok(())
}

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    if argv.iter().any(|a| a == "-h" || a == "--help") {
        print!("{}", cli::usage());
        return;
    }
    if argv.iter().any(|a| a == "-V" || a == "--version") {
        println!("tsup-rs v{}", cli::VERSION);
        return;
    }
    let config = match cli::parse(&argv) {
        Ok(c) => c,
        Err(CliError(msg)) if msg == "__help" => {
            print!("{}", cli::usage());
            return;
        }
        Err(CliError(msg)) if msg == "__version" => {
            println!("tsup-rs v{}", cli::VERSION);
            return;
        }
        Err(e) => fail(format!("{e}\n\n{}", cli::usage())),
    };
    if config.format != cli::Format::Esm {
        fail("only --format esm is supported".to_string());
    }
    let cwd = std::env::current_dir().unwrap_or_else(|e| {
        eprintln!("tsup-rs: error: cannot get cwd: {e}");
        std::process::exit(1);
    });
    if let Err(msg) = run(&config, &cwd) {
        fail(msg);
    }
}
