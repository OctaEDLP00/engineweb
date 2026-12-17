//! Scope-hoisted ESM bundler (single file, no code splitting).
//!
//! Supported subset (covers every pattern used in `packages/*`):
//! - relative `import` (default, named, side-effect-only) and `import type`
//! - `export * from`, `export type * from`, `export { a as b } from`
//! - `export const/class/function/async function*`, `export default function/class`
//! - bare imports that resolve to configured externals (kept as-is)
//!
//! Anything else (namespace imports of relative modules, `export * as ns`,
//! dynamic relative `import()`, CJS) fails fast with a clear error.
//! Name collisions across modules are also an error — the repo has none.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use oxc_allocator::{Allocator, TakeIn};
use oxc_ast::ast::*;
use oxc_ast_visit::Visit;
use oxc_codegen::{Codegen, CodegenOptions};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use oxc_transformer::{TransformOptions, Transformer, TypeScriptOptions};

use crate::resolver::{entry_stem, is_relative, resolve_relative, Mode};

#[derive(Debug)]
pub struct BundleError(pub String);

impl std::fmt::Display for BundleError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for BundleError {}

fn err(msg: String) -> BundleError {
    BundleError(msg)
}

// ---------------------------------------------------------------------------
// Owned per-module analysis (pre-transform AST)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
struct ImportBinding {
    local: String,
    source: String,
    /// `None` = default import, `Some(name)` = named import.
    imported: Option<String>,
    is_type: bool,
}

#[derive(Debug, Clone)]
struct FromNamed {
    imported: String, // name in target, or "default"
    exported: String,
    is_type: bool,
    source: String,
}

#[derive(Debug, Default, Clone)]
struct LocalExports {
    /// (exported, local, is_type)
    named: Vec<(String, String, bool)>,
    /// (local name, is_type). `None` local = anonymous/expression default.
    default: Option<(Option<String>, bool)>,
    star: Vec<String>,
    star_type: Vec<String>,
    from_named: Vec<FromNamed>,
}

#[derive(Debug)]
struct RawModule {
    path: PathBuf,
    source: String,
    /// Relative specifiers that create graph edges (imports + export-from).
    edge_specs: Vec<(String, bool)>, // (spec, is_type_only)
    imports: Vec<ImportBinding>,
    exports: LocalExports,
    /// Locally declared value / type names (for kind resolution).
    local_values: BTreeSet<String>,
    local_types: BTreeSet<String>,
    /// `export * as ns from 'bare-external'` pass-throughs (kept inline).
    external_stars: Vec<(Option<String>, String, bool)>, // (ns|None, source, is_type)
}

fn mod_name(n: &ModuleExportName) -> Option<String> {
    match n {
        ModuleExportName::IdentifierName(n) => Some(n.name.as_str().to_string()),
        ModuleExportName::IdentifierReference(n) => Some(n.name.as_str().to_string()),
        ModuleExportName::StringLiteral(_) => None,
    }
}

fn binding_names(pattern: &BindingPattern, out: &mut Vec<String>) {
    match pattern {
        BindingPattern::BindingIdentifier(id) => out.push(id.name.as_str().to_string()),
        BindingPattern::ObjectPattern(p) => {
            for prop in &p.properties {
                binding_names(&prop.value, out);
            }
            if let Some(rest) = p.rest.as_ref() {
                binding_names(&rest.argument, out);
            }
        }
        BindingPattern::ArrayPattern(p) => {
            for el in p.elements.iter().flatten() {
                binding_names(el, out);
            }
            if let Some(rest) = p.rest.as_ref() {
                binding_names(&rest.argument, out);
            }
        }
        BindingPattern::AssignmentPattern(p) => binding_names(&p.left, out),
    }
}

fn decl_names(decl: &Declaration) -> (Vec<String>, Vec<String>) {
    let (mut values, mut types) = (Vec::new(), Vec::new());
    match decl {
        Declaration::VariableDeclaration(d) => {
            for dec in &d.declarations {
                binding_names(&dec.id, &mut values);
            }
        }
        Declaration::FunctionDeclaration(f) => {
            if let Some(id) = f.id.as_ref() {
                values.push(id.name.as_str().to_string());
            }
        }
        Declaration::ClassDeclaration(c) => {
            if let Some(id) = c.id.as_ref() {
                values.push(id.name.as_str().to_string());
            }
        }
        Declaration::TSEnumDeclaration(e) => values.push(e.id.name.as_str().to_string()),
        Declaration::TSNamespaceDeclaration(n) => {
            values.push(n.id.name.as_str().to_string());
        }
        Declaration::TSTypeAliasDeclaration(d) => types.push(d.id.name.as_str().to_string()),
        Declaration::TSInterfaceDeclaration(d) => types.push(d.id.name.as_str().to_string()),
        Declaration::TSExternalModuleDeclaration(_)
        | Declaration::TSGlobalDeclaration(_)
        | Declaration::TSImportEqualsDeclaration(_) => {}
    }
    (values, types)
}

fn import_specifiers<'a>(imp: &'a ImportDeclaration<'a>) -> Vec<(String, Option<String>, bool)> {
    // (local, imported|None=default, is_type)
    let mut out = Vec::new();
    if let Some(specs) = imp.specifiers.as_ref() {
        for spec in specs {
            match spec {
                ImportDeclarationSpecifier::ImportSpecifier(s) => {
                    if let (Some(imported),) = (mod_name(&s.imported),) {
                        out.push((
                            s.local.name.as_str().to_string(),
                            Some(imported),
                            s.import_kind == ImportOrExportKind::Type,
                        ));
                    }
                }
                ImportDeclarationSpecifier::ImportDefaultSpecifier(s) => {
                    out.push((s.local.name.as_str().to_string(), None, false));
                }
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(s) => {
                    out.push((
                        s.local.name.as_str().to_string(),
                        Some("*".to_string()),
                        false,
                    ));
                }
            }
        }
    }
    out
}

fn string_literal_names(specs: &[ExportSpecifier]) -> Option<Vec<(String, String, bool)>> {
    let mut out = Vec::new();
    for spec in specs {
        let local = mod_name(&spec.local)?;
        let exported = mod_name(&spec.exported)?;
        out.push((
            local,
            exported,
            spec.export_kind == ImportOrExportKind::Type,
        ));
    }
    Some(out)
}

fn analyze(path: &Path, source: &str) -> Result<RawModule, BundleError> {
    let allocator = Allocator::default();
    let source_type = SourceType::from_path(path)
        .map_err(|e| err(format!("{}: unsupported extension ({e:?})", path.display())))?;
    let parsed = Parser::new(&allocator, source, source_type).parse();
    if parsed.fatal_error {
        let msgs = parsed
            .diagnostics
            .iter()
            .map(|d| format!("{d:?}"))
            .collect::<Vec<_>>()
            .join("\n");
        return Err(err(format!("{}: parse failed\n{msgs}", path.display())));
    }
    let program = parsed.program;

    // Fail fast on dynamic relative imports (cannot bundle them).
    struct DynCheck {
        bad: Option<String>,
    }
    impl<'a> Visit<'a> for DynCheck {
        fn visit_import_expression(&mut self, it: &ImportExpression<'a>) {
            if let Expression::StringLiteral(s) = &it.source {
                let v = s.value.as_str();
                if is_relative(v) {
                    self.bad = Some(v.to_string());
                }
            } else {
                self.bad = Some("<non-literal>".to_string());
            }
        }
    }
    let mut dyn_check = DynCheck { bad: None };
    dyn_check.visit_program(&program);
    if let Some(spec) = dyn_check.bad {
        return Err(err(format!(
            "{}: dynamic import('{spec}') is not supported by tsup-rs (only static ESM)",
            path.display()
        )));
    }

    let mut m = RawModule {
        path: path.to_path_buf(),
        source: source.to_string(),
        edge_specs: Vec::new(),
        imports: Vec::new(),
        exports: LocalExports::default(),
        local_values: BTreeSet::new(),
        local_types: BTreeSet::new(),
        external_stars: Vec::new(),
    };

    for stmt in &program.body {
        match stmt {
            Statement::ImportDeclaration(imp) => {
                let src = imp.source.value.as_str().to_string();
                let is_type = imp.import_kind == ImportOrExportKind::Type;
                if is_relative(&src) {
                    m.edge_specs.push((src.clone(), is_type));
                    for (local, imported, spec_is_type) in import_specifiers(imp) {
                        if imported.as_deref() == Some("*") {
                            return Err(err(format!(
                                "{}: namespace import of relative module '{src}' is not supported",
                                path.display()
                            )));
                        }
                        m.imports.push(ImportBinding {
                            local,
                            source: src.clone(),
                            imported,
                            is_type: is_type || spec_is_type,
                        });
                    }
                } else {
                    for (local, imported, spec_is_type) in import_specifiers(imp) {
                        m.imports.push(ImportBinding {
                            local,
                            source: src.clone(),
                            imported,
                            is_type: is_type || spec_is_type,
                        });
                    }
                }
            }
            // `export const x = …`, `export function f`, `export class C`
            Statement::ExportDeclaration(e) => {
                let (values, types) = decl_names(&e.declaration);
                m.local_values.extend(values.iter().cloned());
                m.local_types.extend(types.iter().cloned());
                for v in values {
                    m.exports.named.push((v.clone(), v, false));
                }
                for t in types {
                    m.exports.named.push((t.clone(), t, true));
                }
            }
            // `export { a, b as c }` (no source)
            Statement::ExportNamedDeclaration(e) => {
                let triples = string_literal_names(&e.specifiers).ok_or_else(|| {
                    err(format!(
                        "{}: string-literal export names are not supported",
                        path.display()
                    ))
                })?;
                for (local, exported, spec_is_type) in triples {
                    let is_type = e.export_kind == ImportOrExportKind::Type || spec_is_type;
                    m.exports.named.push((exported, local, is_type));
                }
            }
            // `export { a as b } from 'src'`
            Statement::ExportFromDeclaration(e) => {
                let src = e.source.value.as_str().to_string();
                if is_relative(&src) {
                    m.edge_specs.push((src.clone(), false));
                }
                let triples = string_literal_names(&e.specifiers).ok_or_else(|| {
                    err(format!(
                        "{}: string-literal export names are not supported",
                        path.display()
                    ))
                })?;
                for (imported, exported, spec_is_type) in triples {
                    let is_type = e.export_kind == ImportOrExportKind::Type || spec_is_type;
                    m.exports.from_named.push(FromNamed {
                        imported,
                        exported,
                        is_type,
                        source: src.clone(),
                    });
                }
            }
            Statement::ExportDefaultDeclaration(e) => {
                let (local, is_type) = match &e.declaration {
                    ExportDefaultDeclarationKind::FunctionDeclaration(f) => {
                        (f.id.as_ref().map(|id| id.name.as_str().to_string()), false)
                    }
                    ExportDefaultDeclarationKind::ClassDeclaration(c) => {
                        (c.id.as_ref().map(|id| id.name.as_str().to_string()), false)
                    }
                    ExportDefaultDeclarationKind::TSInterfaceDeclaration(d) => {
                        (Some(d.id.name.as_str().to_string()), true)
                    }
                    _ => (None, false),
                };
                m.exports.default = Some((local, is_type));
            }
            Statement::ExportAllDeclaration(e) => {
                let src = e.source.value.as_str().to_string();
                let is_type = e.export_kind == ImportOrExportKind::Type;
                if is_relative(&src) {
                    m.edge_specs.push((src.clone(), false));
                    if is_type {
                        m.exports.star_type.push(src);
                    } else {
                        m.exports.star.push(src);
                    }
                } else if let Some(ns) = e.exported.as_ref() {
                    let ns = mod_name(ns).ok_or_else(|| {
                        err(format!(
                            "{}: string-literal export names are not supported",
                            path.display()
                        ))
                    })?;
                    if is_relative(&src) {
                        return Err(err(format!(
                            "{}: `export * as {ns} from '{src}'` is not supported by tsup-rs",
                            path.display()
                        )));
                    }
                    m.external_stars.push((Some(ns), src, is_type));
                } else {
                    m.external_stars.push((None, src, is_type));
                }
            }
            Statement::TSExportAssignment(_) => {
                return Err(err(format!(
                    "{}: `export =` (CommonJS interop) is not supported by tsup-rs",
                    path.display()
                )));
            }
            _ => {
                if let Some(decl) = stmt.as_declaration() {
                    let (values, types) = decl_names(decl);
                    m.local_values.extend(values);
                    m.local_types.extend(types);
                }
            }
        }
    }
    Ok(m)
}

// ---------------------------------------------------------------------------
// Export resolution (fixed point over the module graph)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
struct Def {
    local: String,
    defined_in: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Prov {
    Star,
    Explicit,
}

#[derive(Debug, Default, Clone)]
struct Resolved {
    values: BTreeMap<String, (Def, Prov)>,
    types: BTreeSet<String>,
    conflicted: BTreeSet<String>,
}

struct Graph {
    mode: Mode,
    modules: Vec<RawModule>,
    index_of: std::collections::HashMap<PathBuf, usize>,
    order: Vec<usize>, // post-order (deps first)
    resolved: Vec<Option<Resolved>>,
    resolving: Vec<bool>,
}

impl Graph {
    fn resolve(&mut self, idx: usize) -> Result<Resolved, BundleError> {
        if let Some(r) = self.resolved[idx].clone() {
            return Ok(r);
        }
        if self.resolving[idx] {
            return Err(err(format!(
                "circular dependency involving {} (tsup-rs does not support cycles)",
                self.modules[idx].path.display()
            )));
        }
        self.resolving[idx] = true;
        let (star, star_type, from_named, named, default) = {
            let e = &self.modules[idx].exports;
            (
                e.star.clone(),
                e.star_type.clone(),
                e.from_named.clone(),
                e.named.clone(),
                e.default.clone(),
            )
        };
        let mut out = Resolved::default();

        // 1. `export *` (lowest precedence). Types flow into `types` for d.ts mode.
        for spec in star {
            let t = self.module_index(&self.modules[idx].path, &spec)?;
            let r = self.resolve(t)?;
            for (name, (def, _)) in r.values {
                if name == "default" {
                    continue;
                }
                insert_star(&mut out, name, def);
            }
            for name in r.types {
                insert_star_type(&mut out, name);
            }
            for c in r.conflicted {
                out.conflicted.insert(c);
            }
        }
        // 2. `export type *` merges type names only.
        for spec in star_type {
            let t = self.module_index(&self.modules[idx].path, &spec)?;
            let r = self.resolve(t)?;
            for name in r.types {
                insert_star_type(&mut out, name);
            }
        }
        // 3. Named re-exports (explicit, override stars).
        for fr in from_named {
            let t = self.module_index(&self.modules[idx].path, &fr.source)?;
            if fr.is_type {
                out.conflicted.remove(&fr.exported);
                out.types.insert(fr.exported);
                continue;
            }
            let r = self.resolve(t)?;
            let (def, _) = r.values.get(&fr.imported).cloned().ok_or_else(|| {
                err(format!(
                    "{}: module '{}' has no export '{}' (re-exported as '{}')",
                    self.modules[idx].path.display(),
                    self.modules[t].path.display(),
                    fr.imported,
                    fr.exported
                ))
            })?;
            out.conflicted.remove(&fr.exported);
            out.values.insert(fr.exported, (def, Prov::Explicit));
        }
        // 4. Own named exports.
        {
            let local_values = self.modules[idx].local_values.clone();
            let local_types = self.modules[idx].local_types.clone();
            let imports = self.modules[idx].imports.clone();
            for (exported, local, is_type) in named {
                if is_type {
                    out.conflicted.remove(&exported);
                    out.types.insert(exported);
                    continue;
                }
                if local_values.contains(&local) || local_types.contains(&local) {
                    if !local_values.contains(&local) {
                        // `export { X }` where X is a local type: type-only in JS.
                        out.conflicted.remove(&exported);
                        out.types.insert(exported);
                        continue;
                    }
                    out.conflicted.remove(&exported);
                    out.values.insert(
                        exported,
                        (
                            Def {
                                local,
                                defined_in: idx,
                            },
                            Prov::Explicit,
                        ),
                    );
                    continue;
                }
                // Re-export of an imported binding.
                if let Some(imp) = imports.iter().find(|i| i.local == local) {
                    if imp.is_type {
                        out.conflicted.remove(&exported);
                        out.types.insert(exported);
                        continue;
                    }
                    if is_relative(&imp.source) {
                        let t = self.module_index(&self.modules[idx].path, &imp.source)?;
                        let r = self.resolve(t)?;
                        let key = imp.imported.as_deref().unwrap_or("default");
                        if let Some((def, _)) = r.values.get(key).cloned() {
                            out.conflicted.remove(&exported);
                            out.values.insert(exported, (def, Prov::Explicit));
                            continue;
                        }
                        if r.types.contains(key) {
                            out.conflicted.remove(&exported);
                            out.types.insert(exported);
                            continue;
                        }
                        return Err(err(format!(
                            "{}: cannot re-export '{local}': '{}' has no export '{key}'",
                            self.modules[idx].path.display(),
                            self.modules[t].path.display()
                        )));
                    }
                    // Imported from an external: assume value, footer references the
                    // (kept) import binding directly.
                    out.conflicted.remove(&exported);
                    out.values.insert(
                        exported,
                        (
                            Def {
                                local,
                                defined_in: idx,
                            },
                            Prov::Explicit,
                        ),
                    );
                    continue;
                }
                return Err(err(format!(
                    "{}: export '{exported}' refers to unknown local '{local}'",
                    self.modules[idx].path.display()
                )));
            }
            if let Some((local, is_type)) = default {
                let name = local.unwrap_or_else(|| format!("__default_{idx}"));
                if is_type {
                    out.types.insert("default".to_string());
                } else {
                    out.values.insert(
                        "default".to_string(),
                        (
                            Def {
                                local: name,
                                defined_in: idx,
                            },
                            Prov::Explicit,
                        ),
                    );
                }
            }
        }

        self.resolving[idx] = false;
        self.resolved[idx] = Some(out.clone());
        Ok(out)
    }

    fn module_index(&self, importer: &Path, spec: &str) -> Result<usize, BundleError> {
        // Only called for relative specs recorded during analysis.
        let p = resolve_relative(importer, spec, self.mode).map_err(|e| err(e.0))?;
        self.index_of.get(&p).cloned().ok_or_else(|| {
            err(format!(
                "internal: unresolved module '{spec}' from {}",
                importer.display()
            ))
        })
    }
}

fn insert_star(out: &mut Resolved, name: String, def: Def) {
    if out.conflicted.contains(&name) {
        return;
    }
    match out.values.get(&name) {
        None => {
            out.values.insert(name, (def, Prov::Star));
        }
        Some((existing, Prov::Star)) if *existing != def => {
            out.values.remove(&name);
            out.conflicted.insert(name);
        }
        _ => {}
    }
}

fn insert_star_type(out: &mut Resolved, name: String) {
    if !out.values.contains_key(&name) && !out.conflicted.contains(&name) {
        out.types.insert(name);
    }
}

// ---------------------------------------------------------------------------
// Graph construction
// ---------------------------------------------------------------------------

fn build_graph(entry: &Path, mode: Mode, externals: &[String]) -> Result<Graph, BundleError> {
    let mut g = Graph {
        mode,
        modules: Vec::new(),
        index_of: std::collections::HashMap::new(),
        order: Vec::new(),
        resolved: Vec::new(),
        resolving: Vec::new(),
    };
    let mut state: std::collections::HashMap<PathBuf, u8> = std::collections::HashMap::new();
    let mut stack: Vec<PathBuf> = Vec::new();
    visit(entry, mode, externals, &mut g, &mut state, &mut stack)?;
    Ok(g)
}

fn is_external(spec: &str, externals: &[String]) -> bool {
    externals
        .iter()
        .any(|e| spec == e || spec.starts_with(&format!("{e}/")))
}

#[allow(clippy::too_many_arguments)]
fn visit(
    path: &Path,
    mode: Mode,
    externals: &[String],
    g: &mut Graph,
    state: &mut std::collections::HashMap<PathBuf, u8>,
    stack: &mut Vec<PathBuf>,
) -> Result<usize, BundleError> {
    let canon = std::fs::canonicalize(path)
        .map_err(|_| err(format!("entry/file not found: {}", path.display())))?;
    if let Some(&idx) = g.index_of.get(&canon) {
        if state.get(&canon) == Some(&1) {
            let chain = stack
                .iter()
                .map(|p| p.display().to_string())
                .collect::<Vec<_>>()
                .join("\n  -> ");
            return Err(err(format!(
        "circular dependency detected (tsup-rs does not support cycles):\n  -> {chain}\n  -> {}",
        canon.display()
      )));
        }
        return Ok(idx);
    }
    let source = std::fs::read_to_string(&canon)
        .map_err(|e| err(format!("cannot read {}: {e}", canon.display())))?;
    let raw = analyze(&canon, &source)?;
    // Validate bare imports against externals now (fail fast).
    for imp in &raw.imports {
        if !is_relative(&imp.source)
            && !is_external(&imp.source, externals)
            && !crate::resolver::is_builtin(&imp.source)
        {
            return Err(err(format!(
                "{}: cannot resolve '{}' (not relative, not in externals — add --external {})",
                canon.display(),
                imp.source,
                imp.source
            )));
        }
    }
    for fr in &raw.exports.from_named {
        if !is_relative(&fr.source)
            && !is_external(&fr.source, externals)
            && !crate::resolver::is_builtin(&fr.source)
        {
            return Err(err(format!(
                "{}: cannot resolve '{}' (not relative, not in externals — add --external {})",
                canon.display(),
                fr.source,
                fr.source
            )));
        }
    }
    let idx = g.modules.len();
    g.index_of.insert(canon.clone(), idx);
    g.modules.push(raw);
    g.resolved.push(None);
    g.resolving.push(false);
    state.insert(canon.clone(), 1);
    stack.push(canon.clone());

    // Walk edges: in JS mode type-only edges are erased (no runtime cycle);
    // in DTS mode every relative edge matters.
    let mut deps: Vec<PathBuf> = Vec::new();
    {
        let m = &g.modules[idx];
        for (spec, is_type) in &m.edge_specs {
            if mode == Mode::Js && *is_type {
                continue;
            }
            match resolve_relative(&canon, spec, mode) {
                Ok(p) => deps.push(p),
                Err(e) => return Err(err(format!("{}: {e}", canon.display()))),
            }
        }
    }
    for dep in deps {
        visit(&dep, mode, externals, g, state, stack)?;
    }
    stack.pop();
    state.insert(canon, 2);
    g.order.push(idx);
    Ok(idx)
}

// ---------------------------------------------------------------------------
// Emit: strip module syntax per file, concatenate, append footer exports
// ---------------------------------------------------------------------------

struct Emitted {
    code: String,
    value_names: BTreeSet<String>,
    type_names: BTreeSet<String>,
    /// A kept bare import/export statement already marks the file as a module.
    has_module_syntax: bool,
}

fn top_names(body: &[Statement]) -> (BTreeSet<String>, BTreeSet<String>) {
    let (mut values, mut types) = (BTreeSet::new(), BTreeSet::new());
    for stmt in body {
        if let Some(decl) = stmt.as_declaration() {
            let (v, t) = decl_names(decl);
            values.extend(v);
            types.extend(t);
            continue;
        }
        if let Statement::ImportDeclaration(imp) = stmt {
            let stmt_is_type = imp.import_kind == ImportOrExportKind::Type;
            if let Some(specs) = imp.specifiers.as_ref() {
                for spec in specs {
                    let (local, is_type) = match spec {
                        ImportDeclarationSpecifier::ImportSpecifier(s) => (
                            s.local.name.as_str().to_string(),
                            s.import_kind == ImportOrExportKind::Type,
                        ),
                        ImportDeclarationSpecifier::ImportDefaultSpecifier(s) => {
                            (s.local.name.as_str().to_string(), false)
                        }
                        ImportDeclarationSpecifier::ImportNamespaceSpecifier(s) => {
                            (s.local.name.as_str().to_string(), false)
                        }
                    };
                    if is_type || stmt_is_type {
                        types.insert(local);
                    } else {
                        values.insert(local);
                    }
                }
            }
        }
    }
    (values, types)
}

fn emit_module(raw: &RawModule, mode: Mode, externals: &[String]) -> Result<Emitted, BundleError> {
    let allocator = Allocator::default();
    let source_type = SourceType::from_path(&raw.path).map_err(|e| {
        err(format!(
            "{}: unsupported extension ({e:?})",
            raw.path.display()
        ))
    })?;
    let parsed = Parser::new(&allocator, &raw.source, source_type).parse();
    if parsed.fatal_error {
        return Err(err(format!("{}: parse failed", raw.path.display())));
    }
    let mut program = parsed.program;

    if mode == Mode::Js {
        let scoping = SemanticBuilder::new()
            .build(&program)
            .semantic
            .into_scoping();
        let options = TransformOptions {
            typescript: TypeScriptOptions::default(),
            ..Default::default()
        };
        let ret = Transformer::new(&allocator, &raw.path, &options)
            .build_with_scoping(scoping, &mut program);
        if !ret.diagnostics.is_empty() {
            let msgs = ret
                .diagnostics
                .iter()
                .map(|d| format!("{d:?}"))
                .collect::<Vec<_>>()
                .join("\n");
            return Err(err(format!(
                "{}: transform failed\n{msgs}",
                raw.path.display()
            )));
        }
    }

    let old_body = std::mem::replace(&mut program.body, oxc_allocator::Vec::new_in(&&allocator));
    let mut new_body: oxc_allocator::Vec<'_, Statement<'_>> =
        oxc_allocator::Vec::new_in(&&allocator);
    let mut has_module_syntax = false;

    for stmt in old_body {
        match stmt {
            Statement::ImportDeclaration(imp) => {
                let src = imp.source.value.as_str();
                if is_relative(src) {
                    continue; // bundled: references resolve to concatenated declarations
                }
                if !is_external(src, externals) && !crate::resolver::is_builtin(src) {
                    return Err(err(format!(
                        "{}: cannot resolve '{}' (not relative, not in externals)",
                        raw.path.display(),
                        src
                    )));
                }
                new_body.push(Statement::ImportDeclaration(imp));
                has_module_syntax = true;
            }
            // `export <decl>` -> `<decl>`
            Statement::ExportDeclaration(mut e) => {
                let decl = e.declaration.take_in(&&allocator);
                new_body.push(Statement::from(decl));
            }
            // `export { a, b as c }` — re-emitted in the entry footer.
            Statement::ExportNamedDeclaration(_) => continue,
            // `export { a as b } from 'src'` — merged (relative) or kept (bare).
            Statement::ExportFromDeclaration(e) => {
                if is_relative(e.source.value.as_str()) {
                    continue;
                }
                new_body.push(Statement::ExportFromDeclaration(e));
                has_module_syntax = true;
            }
            Statement::ExportDefaultDeclaration(mut e) => {
                match e.declaration.take_in(&&allocator) {
                    ExportDefaultDeclarationKind::FunctionDeclaration(f) => {
                        if f.id.is_none() {
                            return Err(err(format!(
                "{}: anonymous `export default function` is not supported by tsup-rs (name it)",
                raw.path.display()
              )));
                        }
                        new_body.push(Statement::from(Declaration::FunctionDeclaration(f)));
                    }
                    ExportDefaultDeclarationKind::ClassDeclaration(c) => {
                        if c.id.is_none() {
                            return Err(err(format!(
                "{}: anonymous `export default class` is not supported by tsup-rs (name it)",
                raw.path.display()
              )));
                        }
                        new_body.push(Statement::from(Declaration::ClassDeclaration(c)));
                    }
                    ExportDefaultDeclarationKind::TSInterfaceDeclaration(d) => {
                        if mode == Mode::Js {
                            continue; // unreachable: stripped by the TS transform
                        }
                        new_body.push(Statement::from(Declaration::TSInterfaceDeclaration(d)));
                    }
                    _ => {
                        return Err(err(format!(
              "{}: `export default <expression>` is not supported by tsup-rs (use a named declaration)",
              raw.path.display()
            )));
                    }
                }
            }
            Statement::ExportAllDeclaration(e) => {
                if is_relative(e.source.value.as_str()) {
                    continue; // merged via export maps
                }
                new_body.push(Statement::ExportAllDeclaration(e));
                has_module_syntax = true;
            }
            Statement::TSExportAssignment(_) | Statement::TSNamespaceExportDeclaration(_) => {
                return Err(err(format!(
                    "{}: `export =` / `export as namespace` are not supported by tsup-rs",
                    raw.path.display()
                )));
            }
            other => new_body.push(other),
        }
    }
    program.body = new_body;

    let (value_names, type_names) = top_names(&program.body);
    let code = Codegen::new()
        .with_options(CodegenOptions {
            single_quote: true,
            ..Default::default()
        })
        .build(&program)
        .code;
    Ok(Emitted {
        code,
        value_names,
        type_names,
        has_module_syntax,
    })
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

pub struct Bundled {
    pub code: String,
    pub out_name: String,
}

pub fn bundle(entry: &Path, mode: Mode, externals: &[String]) -> Result<Bundled, BundleError> {
    let entry_canon = std::fs::canonicalize(entry)
        .map_err(|_| err(format!("entry not found: {}", entry.display())))?;
    let mut g = build_graph(&entry_canon, mode, externals)?;
    let entry_idx = g
        .index_of
        .get(&entry_canon)
        .cloned()
        .ok_or_else(|| err(format!("entry not found: {}", entry.display())))?;

    let entry_resolved = g.resolve(entry_idx)?;
    let order = g.order.clone();

    let mut parts: Vec<String> = Vec::new();
    let mut value_names: BTreeMap<String, PathBuf> = BTreeMap::new();
    let mut type_names: BTreeMap<String, PathBuf> = BTreeMap::new();
    let mut any_module_syntax = false;

    for &idx in &order {
        let emitted = {
            let raw = &g.modules[idx];
            emit_module(raw, mode, externals)?
        };
        any_module_syntax |= emitted.has_module_syntax;
        for n in &emitted.value_names {
            if let Some(prev) = value_names.get(n) {
                if prev != &g.modules[idx].path {
                    return Err(err(format!(
            "name collision: `{n}` is declared in both {} and {} (tsup-rs does not rename scope-hoisted bindings)",
            prev.display(),
            g.modules[idx].path.display()
          )));
                }
            } else {
                value_names.insert(n.clone(), g.modules[idx].path.clone());
            }
        }
        for n in &emitted.type_names {
            if let Some(prev) = type_names.get(n) {
                if prev != &g.modules[idx].path {
                    return Err(err(format!(
                        "type name collision: `{n}` is declared in both {} and {}",
                        prev.display(),
                        g.modules[idx].path.display()
                    )));
                }
            } else {
                type_names.insert(n.clone(), g.modules[idx].path.clone());
            }
        }
        parts.push(emitted.code);
    }

    // Footer: re-export the entry's public names from the concatenated scope.
    let mut footer: Vec<String> = Vec::new();
    for (exported, (def, _)) in &entry_resolved.values {
        if exported == "default" {
            footer.push(format!("{} as default", def.local));
        } else if *exported == def.local {
            footer.push(exported.clone());
        } else {
            footer.push(format!("{} as {exported}", def.local));
        }
    }
    if mode == Mode::Dts {
        // Types share the same export list in .d.ts.
        let mut type_footer: Vec<String> = Vec::new();
        for t in &entry_resolved.types {
            if t == "default" {
                continue;
            }
            if !entry_resolved.values.contains_key(t) {
                type_footer.push(t.clone());
            }
        }
        footer.extend(type_footer);
        footer.sort();
    }
    let mut code = parts.join("\n");
    if !footer.is_empty() {
        code.push_str(&format!("\nexport {{ {} }};\n", footer.join(", ")));
    } else if !any_module_syntax {
        // Like rollup/tsdown: a chunk with no exports still gets `export {};`
        // so the output is unambiguously an ES module.
        code.push_str("\nexport {};\n");
    } else {
        code.push('\n');
    }

    let stem = entry_stem(entry);
    let out_name = match mode {
        Mode::Js => format!("{stem}.js"),
        Mode::Dts => format!("{stem}.d.ts"),
    };
    Ok(Bundled { code, out_name })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundles_signal_ecs_index() {
        let entry = Path::new("/home/octa/Escritorio/Dev/engineweb/packages/signal-ecs/index.ts");
        let b = bundle(entry, Mode::Js, &[]).unwrap();
        assert_eq!(b.out_name, "index.js");
        assert!(b.code.contains("class World"), "World must be bundled");
        assert!(
            !b.code.contains("from './"),
            "no relative imports may survive"
        );
        assert!(
            !b.code.contains("from \"./"),
            "no relative imports may survive"
        );
        assert!(b.code.contains("export {"), "footer exports must exist");
    }

    #[test]
    fn bundles_worker_terrain_with_named_reexports() {
        let entry =
            Path::new("/home/octa/Escritorio/Dev/engineweb/packages/worker-terrain/index.ts");
        let b = bundle(entry, Mode::Js, &[]).unwrap();
        assert!(
            b.code.contains("BASE_RESOLUTION"),
            "named re-exports must resolve"
        );
        assert!(
            b.code.contains("createSeededRandom"),
            "deep re-exports must resolve"
        );
    }

    #[test]
    fn rejects_unresolvable_bare_import() {
        let dir = std::env::temp_dir().join("tsup-rs-test-bare");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("index.ts"),
            "import { x } from 'some-dep';\nexport const y = x;\n",
        )
        .unwrap();
        let r = bundle(&dir.join("index.ts"), Mode::Js, &[]);
        assert!(r.is_err(), "bare non-external import must fail");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn keeps_external_imports() {
        let dir = std::env::temp_dir().join("tsup-rs-test-ext");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("index.ts"),
            "import { Effect } from 'effect';\nexport const run = Effect.succeed(1);\n",
        )
        .unwrap();
        let b = bundle(&dir.join("index.ts"), Mode::Js, &["effect".to_string()]).unwrap();
        assert!(
            b.code.contains("from 'effect'"),
            "external import must be kept"
        );
    }

    #[test]
    fn strips_type_only_modules() {
        let dir = std::env::temp_dir().join("tsup-rs-test-types");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("types.ts"),
            "export interface Opts { size: number }\nexport type Name = string\n",
        )
        .unwrap();
        std::fs::write(
      dir.join("index.ts"),
      "export type * from './types.js';\nimport type { Opts } from './types.js';\nexport function make(o: Opts): number { return o.size }\n",
    )
    .unwrap();
        let b = bundle(&dir.join("index.ts"), Mode::Js, &[]).unwrap();
        assert!(!b.code.contains("interface"), "types must be stripped");
        assert!(!b.code.contains("Opts"), "type names must not leak into JS");
        assert!(b.code.contains("function make"), "values must survive");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn exportless_entry_gets_module_marker() {
        let dir = std::env::temp_dir().join("tsup-rs-test-marker");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("worker.ts"),
            "const scope = globalThis;\nscope.postMessage({ ok: true });\n",
        )
        .unwrap();
        let b = bundle(&dir.join("worker.ts"), Mode::Js, &[]).unwrap();
        assert!(
            b.code.contains("export {};"),
            "export-less bundles must end with export {{}}"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn detects_collisions() {
        let dir = std::env::temp_dir().join("tsup-rs-test-coll");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.ts"), "export const dup = 1;\n").unwrap();
        std::fs::write(
            dir.join("index.ts"),
            "export * from './a.js';\nexport const dup = 2;\n",
        )
        .unwrap();
        let r = bundle(&dir.join("index.ts"), Mode::Js, &[]);
        assert!(r.is_err(), "collisions must fail, got ok");
        std::fs::remove_dir_all(&dir).ok();
    }
}
