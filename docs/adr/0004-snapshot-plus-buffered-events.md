# Snapshot plus buffered events

Events are not stored, so a client gets only what is sent while it is connected. A client therefore opens the stream, buffers events, loads the snapshot over HTTP and applies the buffer on top; it repeats this after every reconnect, and falls back to the snapshot alone if the stream does not open within 5 s. Events carry the full entity, not a diff, so applying one never needs earlier state.

## Consequences

- Anything sent while a client is offline is recovered only through its next snapshot; there is no replay.
- Events carry no version, so the order "stream first, snapshot second" is what keeps an older snapshot from overwriting a newer event. The kitchen board, whose snapshot can lag behind the events, compares the order's `updatedAt` instead (see `docs/architecture.md`).
