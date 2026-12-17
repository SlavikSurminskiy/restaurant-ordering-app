# Frontend layers with thin stores

The frontend is split into data-access → domain → store → components. HTTP lives in data-access, mapping and rules in domain services, state in NgRx Signal Stores. Stores stay thin: logic sits in services next to them as pure state updaters, which are tested without a store, and a store never injects another store.

## Consequences

- More files per feature, in exchange for logic that is tested in isolation and no coupling between stores.
- App-wide state without a feature behind it (network status, SSE connection) is a plain service exposing signals, not a store.
