---
"@engineweb/event-bus": minor
---

Add `@engineweb/event-bus`: typed publish/subscribe event bus for games. Compile-time checked event names and payloads, idempotent unsubscribe functions, `once` handlers that remove themselves before running, wildcard `onAny` listeners, error isolation through `onError` (emit never throws), mutation-safe dispatch during emits and re-entrant emits, plus allocation-free steady-state dispatch.
