-- Hand-written: each service role may take ids from the sequences of its own schema.
--
-- An autoincrement column (BIGSERIAL, e.g. the outbox id) reads its default from a sequence, and
-- rights on a sequence are separate from rights on its table: without USAGE an INSERT fails with
-- "permission denied for sequence". USAGE allows nextval() only; SELECT (last_value) and UPDATE
-- (setval) are not granted.
--
-- ALTER DEFAULT PRIVILEGES covers sequences created later by the role that runs the migrations;
-- this migration comes before the first table with a sequence, so that one gets the grant from it.
GRANT USAGE ON ALL SEQUENCES IN SCHEMA "auth" TO auth_service;
ALTER DEFAULT PRIVILEGES IN SCHEMA "auth" GRANT USAGE ON SEQUENCES TO auth_service;

GRANT USAGE ON ALL SEQUENCES IN SCHEMA "menu" TO menu_service;
ALTER DEFAULT PRIVILEGES IN SCHEMA "menu" GRANT USAGE ON SEQUENCES TO menu_service;

GRANT USAGE ON ALL SEQUENCES IN SCHEMA "orders" TO orders_service;
ALTER DEFAULT PRIVILEGES IN SCHEMA "orders" GRANT USAGE ON SEQUENCES TO orders_service;
