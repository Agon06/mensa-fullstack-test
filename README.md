# Limited Product Drop

This project implements a small full-stack "limited drop" system where multiple users can race to reserve the same product, hold it for five minutes, and either complete checkout or lose the reservation when it expires.

## Stack

- Backend: Node.js, Express, TypeScript, Prisma, SQLite
- Frontend: React, TypeScript, Axios, Tailwind utility classes
- Tests: Vitest and Supertest

## How race conditions are handled

The critical reservation path uses a database transaction plus an atomic stock update:

1. The API receives `POST /reserve`.
2. Inside a Prisma transaction, it executes `updateMany` on `Product` with a `where` clause that requires `stock >= quantity`.
3. Only requests that still see enough stock can decrement it.
4. The winner then creates a `Reservation` row and an `InventoryLog` row in the same transaction.
5. Any losing request gets a conflict response because the atomic update returns `count = 0`.

This is the important part: instead of reading stock and then updating it later, the code performs the stock decrement as a single guarded write. That removes the classic oversell bug where multiple concurrent requests all read the same stock value before any of them writes back.

## Schema decisions

### Why use a separate `Reservation` table?

Reservations represent a temporary hold, not a completed purchase. Keeping them in their own table makes it easy to:

- track who reserved which product
- track expiration timestamps
- distinguish `PENDING`, `COMPLETED`, and `EXPIRED` states
- expire stale holds without touching completed orders

### Why use a separate `InventoryLog` table?

Inventory changes become auditable. Every reserve, expiration, and checkout-related event is stored with `productId`, `reservationId`, `userId`, `change`, and `reason`, which helps debugging, operations, and future analytics.

## Duplicate-reservation protection

The frontend disables duplicate clicks, but the backend also enforces the rule. Each active reservation stores a unique `activeReservationKey` composed from `userId + productId`. When a reservation is completed or expired, that key is cleared. This prevents the same user from holding multiple active reservations for the same product even under concurrent requests.

## Expiration flow

Each successful reservation gets a five-minute `expiresAt` timestamp. A scheduled cleanup job scans for expired `PENDING` reservations, marks them as `EXPIRED`, restores stock, and writes a log entry. This keeps stock accurate even when users abandon checkout.

## API surface

- `GET /products`: list products and current stock
- `POST /reserve`: attempt to reserve a product
- `POST /checkout`: finalize a valid reservation
- `GET /metrics`: lightweight operational counters
- `GET /health`: health probe

`/metrics` reports product counts, active reservations, completed orders, out-of-stock products, remaining stock, and uptime.

## Scalability

At around 10k concurrent users, the main breaking point would be the database layer:

- SQLite allows limited write concurrency, so reservation spikes would create lock contention.
- A single Node process cannot coordinate reservation pressure across multiple app instances by itself.
- Polling every 5 seconds from a large client base increases read load quickly.

## Scaling plan

To scale this system beyond a demo or coding exercise:

- move from SQLite to a managed database such as Postgres
- add Redis for distributed locking, hot inventory counters, or reservation TTL coordination
- push background expiration and audit work into a queue such as BullMQ
- place the API behind a load balancer and run multiple stateless backend instances
- replace naive polling with websocket or SSE updates where appropriate

## Trade-offs

This design favors strict consistency in the reservation step over raw throughput. Transactions and guarded updates protect correctness, but they also increase pressure on the database during traffic spikes. That is the right trade-off for a limited-drop system, because overselling inventory is usually worse than serving slightly fewer requests per second.

## Tests

The backend test suite includes:

- a reservation expiration test that verifies stock is restored after expiry
- a concurrency simulation that fires 10 simultaneous reserve requests against a product with stock `1`, and confirms only one request succeeds

Run from `backend/`:

```bash
npm run prisma:generate
npm run prisma:push
npm test
```

If `prisma db push` fails in a local Windows environment, there is also a fallback schema bootstrap file:

```bash
npx prisma db execute --file prisma/init.sql --schema prisma/schema.prisma
```
