# Idempotent checkout

The client creates an `Idempotency-Key` per checkout attempt and reuses it on retry; the server has a unique `(userId, idempotencyKey)` constraint and returns the existing order when two requests race. A lost response can be retried safely, and a double click never creates two orders. Any change to the cart starts a new key.
