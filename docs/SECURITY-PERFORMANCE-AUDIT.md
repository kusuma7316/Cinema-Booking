# Security and performance audit (Step 8)

**Application:** Cinema Booking (Next.js 16.5.1, React 19.3, Prisma 7.10, PostgreSQL 16.13, Node 22.19)
**Branch:** `security-performance-audit`, starting from `d9060e6`
**Method:** a baseline inspection of headers, logging, dependencies, schema and queries. Each finding was then fixed, or recorded as an accepted risk, and checked by an automated test. No working feature was rewritten.

## Summary

| Area | Result |
|---|---|
| Security headers | Added (CSP, frame blocking, nosniff, referrer and permissions policies, HSTS); `X-Powered-By` removed |
| Cross-site requests | API writes that carry another site's `Origin` are refused (403) |
| Authentication and sessions | Verified: hashed passwords and tokens, httpOnly cookie, logout and reset end sessions, lockout. Stale rows are now pruned |
| Authorization (IDOR) | Verified on every booking, payment, ticket, PDF and cancel route |
| Database integrity | Partial unique indexes and CHECK constraints added as database-level guarantees |
| Inventory abuse | One customer can hold at most 10 seats at a time |
| Privacy and logging | Server logs no longer contain query values (emails, hashes, tokens); the password hash is no longer loaded for display |
| Dependencies | 1 critical, 1 low and 1 high (runtime) fixed; 3 high in the Prisma CLI accepted (see below) |
| Performance | No N+1 queries; pages under 41 ms at p95 locally; 25 simultaneous bookings at about 80/s |
| Tests | API suite 53 → 57 checks; browser suite 22/22; all passing |

## 1. Security headers

Before the audit, responses carried no security headers and advertised `X-Powered-By: Next.js`. Every response now sends the following ([next.config.ts](../next.config.ts)):

| Header | Value / purpose |
|---|---|
| `Content-Security-Policy` | `default-src 'self'`; scripts, styles, fonts and connections only from this site; `img-src 'self' data: blob:` (QR codes); `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` (clickjacking) |
| `Referrer-Policy` | `strict-origin-when-cross-origin`, so the one-time tokens in email links never leave the site in a `Referer` |
| `Permissions-Policy` | camera, microphone, geolocation, payment and USB disabled |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` (production builds; browsers apply it only over HTTPS) |

**Trade-off:** the CSP allows `'unsafe-inline'` scripts. Next.js's stricter nonce-based CSP is documented as incompatible with Partial Prerendering, which this app uses. React escapes all rendered text, the app never injects HTML, and every other source is locked to this origin. A browser walkthrough of every page type recorded **zero CSP violations**.

## 2. Authentication, sessions and authorization

| Check | Status | Evidence |
|---|---|---|
| Passwords hashed (scrypt, per-user salt) | Verified | test *passwords are stored only as salted hashes* |
| Session token random (256-bit), stored only as SHA-256 | Verified | same test |
| Cookie `httpOnly`, `SameSite=Lax`, `Secure` in production, 30-day expiry | Verified | [src/lib/auth.ts](../src/lib/auth.ts) |
| Logout ends the session server-side | Verified | test *sign in, wrong password and sign out* |
| Password reset ends every session | Verified | test *reset link changes the password once and signs out everywhere* |
| Reset and verification links: 1 h / 24 h, single use, hashed | Verified | tests *expired reset links are refused*, *the emailed link confirms the account, once* |
| Sign-in lockout (5 per email, 50 per address, 15 min) | Verified, plus a **fix during Step 7**: without a proxy address header every visitor shared one bucket | tests *sign-in locks after 5 failures…*, *the per-address limit applies to known addresses only* |
| **New:** cross-site API writes refused | Fixed | test *API writes from another website are refused* |
| **New:** stale sessions, used/expired email tokens and day-old sign-in attempts are pruned | Fixed | [src/lib/auth.ts](../src/lib/auth.ts) |
| Another customer's booking, payment page, ticket, PDF, cancel | Verified: indistinguishable from "not found" | API tests *another customer can't see, pay for or cancel my booking*, *PDF tickets: owner only*; browser test *other customers' bookings… not reachable by changing the URL* |
| Cancelled or expired bookings never treated as confirmed | Verified: tickets, PDFs and confirmation pages require `status = CONFIRMED` **and** a ticket code; cancelling clears the ticket code | test *a cancelled booking's ticket stops working* |

**Why the cross-site check was needed:** `SameSite=Lax` stops other websites from using a signed-in session. It does not stop *login CSRF*, where another site signs a visitor into an attacker's account, or posts to endpoints that need no cookie. The new [src/proxy.ts](../src/proxy.ts) refuses any `/api` write whose `Origin` names another host. During the audit, its first version used Next's server hostname and wrongly refused real same-site requests; the test caught this, and it now compares against the host the browser addressed.

## 3. Database integrity

Existing constraints (verified): foreign keys on every relation; unique booking, payment and refund references; unique ticket codes; unique `(customer, idempotency key)` and `(reservation, idempotency key)`; one `performance_seats` row per seat per performance.

**Added** ([migration `add_integrity_constraints`](../prisma/migrations)). The application already guaranteed these with row locks; the database now enforces them too, so a future bug or a manual edit fails loudly instead of corrupting data:

| Constraint | Guarantees |
|---|---|
| `one_active_booking_per_seat`: unique `reservation_seats(performance_seat_id) WHERE status = 'ACTIVE'` | A seat can never be in two live bookings |
| `one_pending_payment_per_reservation` | At most one open payment attempt per booking |
| `one_settled_payment_per_reservation`: `status IN ('SUCCEEDED','REFUNDED')` | A booking is paid, and refunded, at most once |
| `CHECK` price and amount `>= 0`; show `ends_at > starts_at`; capacity `> 0` | No negative money or impossible shows |

Prisma's schema language can't express partial indexes or CHECK constraints, so these are hand-written SQL. Before relying on them, I verified that `prisma migrate diff` ignores them: the schema stays drift-free, and future migrations won't drop them. Test: *the database itself refuses double bookings and negative money*.

**Also added:** an index on `reservation_seats.performance_seat_id` (a foreign key with no index) and on `login_attempts.created_at` (for pruning).

**Locking model (reviewed, unchanged):** bookings lock seats `FOR UPDATE` in id order. Payments and cancellations lock the reservation, then its seats, in the same order, so there are no deadlocks; the test *overlapping seat sets don't deadlock* covers this. Deletes cascade only from a reservation to its own seat rows and payments. Customers, performances and seats are protected by `RESTRICT`.

**Inventory abuse (new):** a customer can have at most **10 seats on hold** at once. Before this, one account could repeatedly hold an entire auditorium for 10 minutes at a time. Test: *one customer can't hold more than 10 seats at once*.

## 4. Privacy and logging

| Check | Result |
|---|---|
| Passwords, reset tokens and session cookies never logged | Verified: no code logs them |
| **Server error logs** | **Fixed.** Five places logged whole error objects. Prisma's error text repeats the query's arguments: an email address and a password hash appeared in a development error screenshot during this project. All server errors now go through [src/lib/log.ts](../src/lib/log.ts), which records only the error name, code and first line |
| Data loaded for pages | **Fixed.** The booking loader read the whole customer row, including the password hash. It now selects id, name and email only. (The hash never reached the browser, because only explicit props are sent to client components) |
| API responses | Return only what the screen needs (ids, names, references, prices, statuses) |
| Error messages to customers | Generic for server errors; no stack traces or SQL |
| Debug output in production | Off. SQL query logging only with `PRISMA_QUERY_LOG=1`, used for this audit |
| Personal pages and APIs cached? | No: pages send `Cache-Control: private, no-store`, APIs `no-store`, PDFs `private, no-store` |

## 5. Dependencies

`npm audit` before: **6 vulnerabilities (1 critical, 4 high, 1 low)**.

| Package | Severity | Runs in | Action |
|---|---|---|---|
| `cross-spawn` | critical | development tooling | Fixed (`npm audit fix`, non-breaking) |
| `minimatch` | low | development tooling | Fixed (`npm audit fix`) |
| `nodemailer` 7.0.13 | high (SMTP command injection, parser DoS…) | **production** | **Upgraded to 10.6.6.** The app uses only `createTransport`/`sendMail`; the Mailpit-backed email tests pass |
| `prisma`, `@prisma/config`, `effect` | high (ReDoS in a schema parser) | **migration CLI only** | **Accepted.** npm's only "fix" is downgrading Prisma 7 → 6. The issue is in the CLI's config parser, which never runs inside the application. Re-check when Prisma 7 publishes a patched release |

Also upgraded: Next.js 16.4.6 → 16.5.1, React 19.3.0 → 19.3.1. `npm audit fix --force` was **not** used.

## 6. Performance

Measured on a production build on the development laptop, with PostgreSQL in Docker. Reproduce with `npm run benchmark -- http://127.0.0.1:3123`.

**Database queries per request** (counted with `PRISMA_QUERY_LOG=1`):

| Page / API | Queries |
|---|---|
| What's on | 5 |
| Production details | 6 |
| Seat map (48 seats) | 9 |
| Live seat status (polled every 5 s) | 2 |
| Payment, ticket, booking details, PDF | 12 |
| My bookings | 11, **unchanged with 1 or 5 bookings**: no N+1 |

Prisma loads each relation with one batched query, so counts don't grow with the number of seats or bookings. Booking history is also capped at the newest 500 rows.

**Response times** (30 requests each, full body received):

| Request | p50 | p95 | max |
|---|---|---|---|
| What's on page | 26.6 ms | 32.9 ms | 43.0 ms |
| Production details page | 28.9 ms | 34.8 ms | 37.4 ms |
| Seat map page | 27.9 ms | 40.4 ms | 48.5 ms |
| Live seat status API | 7.6 ms | 8.9 ms | 9.6 ms |
| My bookings page | 30.9 ms | 34.4 ms | 46.0 ms |
| Booking details page | 29.1 ms | 38.6 ms | 50.0 ms |
| PDF ticket generation | 46.2 ms | 62.9 ms | 64.2 ms |
| Hold seats (`POST /api/reservations`) | 31.5 ms | 37.9 ms | – |
| Pay (`POST /api/payments`) | 26.4 ms | 30.0 ms | – |

**Concurrency:**

| Scenario | Result | Wall time |
|---|---|---|
| 25 customers hold 25 different seats at once | 25/25 succeeded, about 82 bookings/s | 304 ms |
| 20 customers race for 1 seat | 1 succeeded, 19 told "just taken", 1 active booking row | 153 ms |

**Noted, not changed:**
- Each seat-map viewer polls every 5 s, and each poll runs a small expiry update. At this scale it costs about 8 ms. For very large audiences, a scheduled expiry job plus server push would replace polling.
- Payment and ticket pages use 12 small queries. Prisma's `relationJoins` could cut this to one, but at these timings it isn't worth the change.

## 7. Accepted risks and remaining gaps

| Item | Why it's acceptable now | What would close it |
|---|---|---|
| CSP allows inline scripts | Required by Partial Prerendering; no HTML injection paths; everything else locked to this origin | Turn off PPR and use per-request nonces through `proxy.ts` |
| Prisma CLI advisories | CLI only, never in the running app | Upgrade when Prisma 7 ships a fix |
| No door-side **QR verification** | Not built: it needs staff accounts and roles. The ticket design is ready for it (random 128-bit code, cleared on cancellation) | A staff "scan" endpoint that accepts only `CONFIRMED` bookings with a matching code, checks the performance, and marks the ticket used |
| No rate limit on registration | New accounts can't book until their email is confirmed, and each email can be used once | Per-address limit on `/api/auth/register` |
| Client address read from `X-Forwarded-For` | Correct behind a reverse proxy that sets it; with no header, the per-address limit is off and the per-email limit still applies | Configure the proxy to overwrite the header |
| Mock payments | No card data is collected | A real payment provider, with webhooks for confirmation and refunds |

## 8. Regression

After all changes: `npm run lint` passes; `npm run build` succeeds; the API suite (`scripts/test-reservations.mjs`) passes **57/57** on three consecutive runs; the browser suite passes **22/22**; the server log recorded no errors.
