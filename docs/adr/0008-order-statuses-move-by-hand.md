# Order statuses move by hand

Statuses go NEW → PREPARING → READY → COMPLETED one step at a time on the kitchen board, or any step forward or a cancel from the orders page; both are for admins. The board's step goes from kitchen-service to orders-service through Kafka (`kitchen.events`), and orders-service applies it only while the order is still in the step's `from` status, so it stays the only writer of orders.

## Considered options

- **A server timer** that moved every order on every 20 s. It ran until stage B of `docs/microservices.md` and was removed with the kitchen board.
- **A kitchen-service timer** with a due time per order, planned first for stage B and replaced by the manual board before it was built.
- **A separate kitchen role.** Rejected for now: admins use the board (see `docs/production-readiness.md`).

## Consequences

- Two ways to change a status (the board and the orders page) exist side by side. kitchen-service answers 409 when its copy is no longer in the status the board showed, and orders-service skips a step whose `from` no longer matches the order.
