# @engineweb/game-save

## 0.1.0

### Minor Changes

- 7ab0d5e: Add `@engineweb/game-save`: versioned game saves. Every payload is written in a `{ version, savedAt, data }` envelope; `load()` upgrades older saves through a chain of per-version migrations, refuses saves from a newer schema, and reports corrupt files, missing steps and failed validation as statuses instead of throwing (while `save()` rejects so writes are never half-applied). Includes `'clone'`/`'json'`/custom codecs, a `validate` hook that runs after migrations, `info()` metadata reads without migration, and a structural `SaveBackend` that `browser-storage` namespaces satisfy with no dependency.

## 0.0.1

Initial release.
