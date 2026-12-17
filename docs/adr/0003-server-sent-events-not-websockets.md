# Server-Sent Events, not WebSockets

All live data flows one way, from server to client; writes are ordinary REST calls. So live updates use Server-Sent Events: SSE works over plain HTTP, reconnects by itself and carries the auth cookie.

## Consequences

- One long-lived connection per browser tab; over HTTP/1.1 a browser keeps at most 6 connections per origin, so HTTP/2 is needed in production (see `docs/production-readiness.md`).
