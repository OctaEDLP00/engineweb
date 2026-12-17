# @engineweb/event-bus

## 0.1.0

### Minor Changes

- 7ab0d5e: Add `@engineweb/event-bus`: typed publish/subscribe event bus for games. Compile-time checked event names and payloads, idempotent unsubscribe functions, `once` handlers that remove themselves before running, wildcard `onAny` listeners, error isolation through `onError` (emit never throws), mutation-safe dispatch during emits and re-entrant emits, plus allocation-free steady-state dispatch.

## 0.0.1

Initial release.
