# tsup-rs

Minimal [tsup](https://tsup.egoist.dev)-compatible TypeScript library bundler
written in Rust, powered by [oxc](https://oxc.rs). It covers exactly the subset
this monorepo uses — nothing more:

```text
tsup-rs <entry...> --format esm --dts --clean --out-dir dist
```

## Usage

From any `packages/*` dir (same flags as the `build` scripts):

```bash
# build + d.ts, like `tsdown index.ts --format esm --dts --clean`
tsup-rs index.ts --format esm --dts --clean

# second entry without cleaning (worker-terrain, audio-synthesis)
tsup-rs src/worker.ts --format esm --dts --out-dir dist --no-clean
```

Full options (`tsup-rs --help`):

| Flag | Effect |
|---|---|
| `--format esm` | Only `esm` is supported; anything else is an error |
| `--dts` | Emit bundled `.d.ts` (delegates emit to local `tsc`, bundles with the same pass) |
| `--clean` / `--no-clean` | Remove `<out-dir>` first (default: clean) |
| `--out-dir` / `--outDir` | Output dir (default: `dist`) |
| `--external <pkg>` | Extra externals (repeatable, comma-separated) |
| `--no-external` | Don't auto-externalize `dependencies`/`peerDependencies` |
| `--silent` | Suppress informational output |
| `--no-fixed-extension` | Accepted no-op (output is always `<entry-basename>.js`) |

Dependencies and peerDependencies from the nearest `package.json` are external
by default (tsup behavior); `node:*` builtins always are. Anything else that is
neither relative nor external is a hard error.

## How it works

1. **Graph** — resolve relative imports (`./x.js` → `./x.ts`, `import type`
   included) into a module graph. Cycles are an error (the repo has none).
2. **Transform** — per module, strip types with `oxc_transformer` (ESNext, no
   downleveling) and print with `oxc_codegen`.
3. **Link** — drop relative imports, unwrap `export <decl>`, inline
   `export *` / `export { a as b } from` via resolved export maps, concatenate
   in post-order, append one `export { … };` footer. Export-less bundles get a
   trailing `export {};` (rollup parity, keeps the ESM module goal).
4. **DTS** — run the workspace `tsc -p <tsconfig> --declaration
   --emitDeclarationOnly`, then bundle the emitted `.d.ts` with the same
   linking pass (types included in the footer).

No renaming is performed: colliding top-level names across modules are a hard
error naming both files (verified: zero collisions in this repo).

## Supported / unsupported

Supported: default/named/side-effect imports, `import type`, `export *`,
`export type *`, named re-exports, `export default function/class` (named),
kept-as-is bare externals.

Unsupported (clear error, non-zero exit): `--format cjs/iife`, namespace
imports of relative modules, `export * as ns from` (relative), anonymous /
expression `export default`, dynamic relative `import()`, `export =`, CJS
input, globs, code splitting, watch mode, sourcemaps, shims.

## Develop

```bash
cargo test    # 17 unit + fixture tests (bundle real packages)
cargo clippy  # must be clean
cargo fmt --check
```

`target/` is gitignored; `Cargo.lock` is committed (binary crate).
Requires `rustc >= 1.97` (oxc) and node `tsc` on the workspace for `--dts`.
