# The client sends the prices it showed

Checkout sends the prices the customer saw. The server compares them with the menu and answers `409 { conflicts }` (price changed, dish unavailable or removed) without creating anything, so a customer never pays a price they were not shown. The cart also checks itself against the live menu and blocks checkout while it is out of date, so the 409 dialog is the last line of defence for changes that arrive during checkout.
