# Kemisto API

Node 24+, Express 5, Sequelize 6 and MySQL. The directory structure follows the supplied BechoJi API with config, models, controllers, routes, services, handlers and utils under src, plus a root server.js.

## Configuration and startup

### Google sign-in (business Admin only)

Set `FIREBASE_PROJECT_ID` to the dedicated Kemisto Firebase project. It must match the business Admin's `NEXT_PUBLIC_FIREBASE_PROJECT_ID`. Enable the Google provider and authorize the Admin hostname in Firebase Authentication. The project-ID-only Admin SDK setup verifies Firebase ID-token signatures against Google's public certificates; private service account credentials are not needed for this flow. The API rejects unverified emails, non-Google providers, Firebase tenant tokens and emulator configuration. Expired/invalid tokens fail closed.

`POST /auth/firebase-login` accepts `{ "idToken": "..." }`. An active business user is found by Firebase UID or verified email and linked once, then receives the normal business-only HttpOnly session. Existing roles remain unchanged, inactive/invited users are blocked, and platform tables/sessions are never used. An unknown user receives `{ registrationRequired: true, email, name }` with no account or session created. They continue through registration using `{ name, slug, phone, whatsappConsent: true, idToken }` instead of email/password. The API derives identity from the verified token, stores it in the pending challenge and creates the business user after validating the supplied Indian mobile number; Google signup does not require phone OTP. Password recovery can subsequently establish an email/password login if desired.

Run `npm run db:migrate` to add nullable `firebase_uid` columns to `users` (unique) and `registration_challenges`. No data is deleted. Do not reuse the Leads Firebase project or copy its configuration into Kemisto. Firebase settings are documented in `.env.example`; no provider/project has been silently selected. Reference: [Firebase Google popup sign-in](https://firebase.google.com/docs/auth/web/google-signin) and [server token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens).

Copy .env.example to .env. Database connection construction is in src/config/database.js and uses DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASS. The local database is localhost:3306 / kemisto.com.

Run npm ci, npm run db:init, then npm start. Initialization performs additive schema setup and seeds sample business data only when the businesses, users and pharmacies tables are all empty. Startup also initializes a completely empty database and applies the same empty-business check. Startup never calls sync({force:true}) or sync({alter:true}). For an existing schema, run npm run db:migrate after updates. Existing pharmacy/user records are assigned businesses during migration.

Initial sample data includes 10 businesses, one store each, 200 medicines, pharmacy profiles, clearly fictional licence/pharmacist details, sample analytics, support requests and unpaid plan requests. Each business receives separate Owner, Manager and Viewer accounts. Generated passwords are saved in .local/initial-accounts.json, which is Git-ignored. Existing data prevents seeding; subsequent initialization preserves accounts and passwords. The separate superadmin tables do not block business seeding. Set SEED_INITIAL_DATA=false to disable sample initialization, including for production deployments.

ADMIN_ORIGIN and SUPERADMIN_ORIGIN must be different, trusted application origins. The local defaults are http://localhost:3001 and http://localhost:3003. The API listens on 127.0.0.1:4000. Keep it behind the application proxies or an appropriately configured ingress.

## Authentication and authorization

Business users and platform administrators have separate account tables, session tables, cookie names, login endpoints and recovery-token audiences. The business app proxy cannot forward platform paths or platform cookies. The superadmin proxy cannot forward business paths or business cookies.

Business accounts use Owner, Manager or Viewer. Every write is authorized on the server and scoped to the authenticated business. Viewer cannot write. Only Owner can create branches, manage staff, configure domains, request plans or manage agent credentials. Managers can edit inventory, pharmacy details and disclosures. Owner accounts cannot be deleted or demoted through staff APIs.

Production cookies use Secure, HttpOnly, SameSite=Strict and __Host- prefixes. Sessions expire after eight hours. Logout, password resets, password changes and staff access changes revoke sessions. Passwords use versioned salted scrypt hashes. Legacy hashes remain verifiable and are upgraded after successful login.

No public endpoint creates superadmin accounts. Initialization and API startup now seed the first Superadmin automatically when the platform-admin table is empty and both SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD are configured in the local environment. The configured local account is superadmin@yopmail.com; its password is kept only in the ignored local .env, never in source code. Existing accounts (including inactive accounts) and passwords are preserved. A database advisory lock prevents competing initializers from creating duplicate seed accounts. Set SEED_SUPERADMIN=false to disable this independently of SEED_INITIAL_DATA. Business data does not prevent the first Superadmin from being seeded, and an existing Superadmin does not prevent empty-business seeding. `npm run db:init` applies schema setup and both seed checks. The manual `npm run superadmin:create` command remains available for explicit additional provisioning. Rotate the initial password using Password security after signing in; bootstrap credentials can then be removed from deployment configuration without affecting the existing account.

## Routes

| Method | Path                                       | Access / purpose                                                            |
| ------ | ------------------------------------------ | --------------------------------------------------------------------------- |
| GET    | /health                                    | Database readiness                                                          |
| POST   | /auth/register                             | New business and first owner                                                |
| POST   | /auth/login                                | Business sign-in                                                            |
| GET    | /auth/me                                   | Business account identity                                                   |
| POST   | /auth/logout                               | Revoke business session                                                     |
| POST   | /auth/forgot-password                      | Queue recovery instructions                                                 |
| POST   | /auth/reset-password                       | Consume a one-use invitation/recovery token                                 |
| POST   | /auth/change-password                      | Reauthenticate and rotate own password                                      |
| GET    | /business/state                            | Current business branches, stock, staff, invoices, tickets and audit events |
| POST   | /business/commands                         | Atomic, authorized business mutations                                       |
| GET    | /business/analytics?storeId=1&days=7       | Recorded website activity                                                   |
| GET    | /business/domain?storeId=1                 | Domain DNS challenge                                                        |
| GET    | /business/subdomain?storeId=1&slug=example | Owner-only subdomain availability check                                     |
| POST   | /business/domain                           | Verify ownership TXT record                                                 |
| POST   | /business/agent                            | Issue or revoke a branch-scoped agent credential                            |
| POST   | /agent/inventory                           | Idempotent authenticated inventory upload                                   |
| POST   | /platform/auth/login                       | Superadmin sign-in                                                          |
| GET    | /platform/auth/me                          | Superadmin identity                                                         |
| POST   | /platform/auth/logout                      | Revoke superadmin session                                                   |
| POST   | /platform/auth/forgot-password             | Platform recovery                                                           |
| POST   | /platform/auth/reset-password              | Consume a platform-only recovery token                                      |
| POST   | /platform/auth/change-password             | Rotate superadmin password                                                  |
| GET    | /platform/state                            | Platform operations data                                                    |
| POST   | /platform/commands                         | Pharmacy status/plan, support and verified payment operations               |
| GET    | /public/stores/:slug                       | Published, unsuspended pharmacy and public disclosures                      |
| POST   | /public/stores/:slug/events                | Aggregate visit/search/contact counters                                     |
| GET    | /public/resolve?host=pharmacy.example.com  | Resolve a verified custom domain                                            |

The earlier /admin/profile, /admin/summary, /admin/medicines, /admin/licences and /admin/pharmacists routes remain available with authorization, tenant scoping and revision updates.

## Business commands

POST /business/commands receives revision (from /business/state) and an operations array. Changes are committed in one transaction. A stale revision returns 409 and no partial changes are committed.

- store.create accepts name, slug and city.
- store.update accepts supported profile fields, logo, template, plan request and domain.
- medicines, licences and pharmacists support .create, .update and .delete.
- medicines.bulk imports up to 10,000 validated rows atomically. Matching SKUs are updated.
- staff.create queues an invitation with Manager or Viewer access.
- staff.update changes name/role. staff.delete revokes access.
- ticket.create sends a support request to the platform.

Each command identifies storeId, optional record id and data. All identifiers are checked against the signed-in business. The server generates invoices, audit records, token hashes and ownership fields.

Images accept actual PNG, JPEG and WebP signatures, up to 2 MB each. SVG and arbitrary data URLs are rejected.

## Platform commands

Only a separately authenticated platform administrator may call /platform/commands.

- pharmacy.update changes plan or suspension state and requires expectedVersion from the current record.
- ticket.update changes Open/Resolved and requires expectedVersion.
- invoice.mark-paid requires a verified external payment reference. It activates the requested plan once.

Plan requests create Awaiting payment records using server prices. The API does not charge a card or pretend a payment succeeded. Confirm received payments through superadmin after verifying an external receipt.

## Sync agents

Issue a token with POST /business/agent using storeId and action=issue. The token is returned once. Store its plaintext securely on the agent. Only its hash is retained by the API. action=revoke invalidates it.

POST /agent/inventory uses Authorization: Bearer TOKEN with batchId, rows and optional fullSnapshot. Rows contain name, sku, pack, quantity and price. Reusing the same batch ID with the same payload returns the prior result. A different payload returns 409. A full snapshot sets absent SKUs out of stock instead of deleting medicine records. Software-specific Windows connectors remain external clients of this API.

## Email and domains

Invitations and recovery are queued in MySQL. Configure SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS and SMTP_FROM. Run a single scheduled worker using npm run mail:deliver. No emails are delivered while SMTP is unconfigured. Recovery tokens expire after one hour and work once. Mail content is cleared after delivery.

Domains use a random ownership TXT challenge and are resolved publicly only after verification. DNS CNAME routing and HTTPS certificates still need configuration at the hosting provider. The application never edits external DNS automatically.

## Verification

npm test runs unit tests and optionally database integration checks. For integration tests, load .env and set TEST_DB_NAME. Tests create unique records and clean them up. Never point ad hoc destructive tests at production.

The integration checks cover cross-realm credentials/cookies, tenant isolation, overposting, CSRF origins, viewer authorization, concurrent stale writes, transactional rollback, bulk imports, one-use invitation tokens, password rotation, pending plans, payment activation, agent idempotency/revocation, analytics and suspension.

Security references:

- https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- https://sequelize.org/docs/v6/other-topics/transactions/

Owner-only store.update accepts slug for changing the public subdomain. Names are normalized, checked against reserved names and rechecked for uniqueness when saved. GET /business/subdomain checks availability without reserving a name or revealing the owning business. Database uniqueness prevents competing stores from claiming one address.

Store location: store.update accepts location as null, or an object with finite numeric latitude (-90 to 90), longitude (-180 to 180), and optional nonnegative accuracyMeters. Pins are stored in per-branch settings and returned by business/state and published public store responses. No schema migration is required. Existing tenant and role checks apply.

Branch QR settings: store.update accepts qrCode with heading (1-80 characters), caption (1-180) and showPhone (boolean), or null. Settings are scoped to the owned branch and stored in its existing settings JSON. Business state includes storefrontOrigin derived from STOREFRONT_ORIGIN (or BASE_DOMAIN defaults) for correct QR destinations. No database migration or external QR service is required.

## Business registration and WhatsApp verification

- `GET /auth/subdomain?slug=lifecare`: public, rate-limited availability check. Returns only the normalised slug, availability and website base domain. Existing/unpublished/suspended stores still reserve their address.
- `POST /auth/register`: accepts name, email, password, slug, phone and `whatsappConsent: true`. Validates the address, hashes the password, sends a verification code and returns HTTP 202 with an opaque challenge ID, masked phone, expiry and resend time. It does not create an account or session yet.
- `POST /auth/register/verify`: accepts challengeId and a six-digit code. Creates the business, first pharmacy and Owner in one transaction only after verification, then issues the business session cookie. Availability is checked again; the database unique constraint resolves competing claims.
- `POST /auth/register/resend`: accepts challengeId. Codes expire after five minutes, have five allowed attempts, and can be resent after 60 seconds. Resending invalidates the prior code. Challenges are row-locked, single-use and restricted to the business registration realm.

Run `npm run db:migrate` for the additive registration-challenge table and nullable user phone/verification/consent columns. Existing accounts keep working. OTP digests use HMAC with `REGISTRATION_OTP_SECRET` (at least 32 private characters). Pending records contain password hashes, never plaintext passwords. Completed challenges clear password/code hashes; old expired records are cleaned when registrations start. Verification records persist the phone and consent/verification dates on the Owner. The verified phone initially becomes the pharmacy contact number.

### Pending WhatsApp provider connection

The owner will supply the WhatsApp API provider later. The isolated sender is `src/services/whatsapp.service.js`. No vendor integration or successful real delivery is claimed. Missing configuration returns 503 before any account or verification challenge is created; codes are never returned in API responses or logs. Do not introduce a production OTP bypass.

An optional private HTTPS delivery adapter can be connected with `WHATSAPP_OTP_DELIVERY_URL` and `WHATSAPP_OTP_DELIVERY_TOKEN`. This is an internal adapter contract, not a claim that every WhatsApp vendor accepts this payload:

Request: authenticated POST JSON containing `to` (E.164 phone), `code`, `purpose: "business_registration"`, `expiresInSeconds: 300`, and `brand: "Kemisto"`.

Response: a successful HTTP response with `{ "accepted": true, "messageId": "provider-message-id" }`. The adapter must call the selected WhatsApp provider with the approved authentication template and return success only after that provider accepts the message. Provider credentials belong only on the API/adapter server. For Meta deployments, consult the [official authentication template reference](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-hsm/); the concrete vendor mapping remains pending.

Tests use a mocked delivery adapter and ORM; no real WhatsApp messages are sent. `npm test` covers validation, reserved/taken addresses, OTP hashing, verification-before-account creation, wrong-attempt limits, expiry, resend, replay prevention and subdomain changes between steps. The optional isolated MySQL integration test also follows the new two-step flow and mocks delivery.

## Superadmin-created business accounts

`POST /platform/businesses` requires an active platform session and the trusted Superadmin origin. Its strict payload contains `pharmacyName`, `slug`, `ownerName`, `ownerEmail`, `phone`, optional `city`, optional `plan` (Starter/Professional/Business), and `accessMethod` (invite/password). Password access additionally requires `password` (12-128 characters). Invite access rejects a supplied password. Role, business IDs, verification flags and Firebase IDs cannot be supplied.

The API always assigns the business Owner role in the users table. It checks owner email and subdomain uniqueness, hashes the password (or an unknowable random value for invitations), then creates a business, unpublished pharmacy, owner and audit entry in one transaction. Invite mode also creates a business-scoped, single-use one-hour password setup token and outbox message in the same transaction. The refreshed platform state is read before committing. No login session or PlatformAdmin record is created, no phone verification or WhatsApp consent is fabricated, and no invoice or payment confirmation is generated by assigning a plan.

A 201 response contains the platform state and a `created` summary. Invite responses include `setupLink`, `expiresAt` and `emailDeliveryConfigured`, available only to the authenticated Superadmin and not persisted in the frontend. Never log this setup URL. It is intentionally usable for manual onboarding when SMTP is absent; the existing mail worker delivers queued invitations when configured. Password-mode responses never contain the password or hash. Unique constraints remain authoritative if concurrent requests claim the same email/address.

`GET /platform/subdomain?slug=...` uses the same platform authentication and returns only the address, availability and base domain. Provisioning is rate-limited to 30 accounts per platform administrator per hour. The business Admin proxy cannot forward either endpoint, and business-session cookies cannot authenticate the platform realm. No schema migration is needed for these endpoints.

## Public medicine directory search

`POST /public/medicine-search` accepts a strict read-only search body: `{ q, city?, latitude?, longitude?, radiusKm?, page? }`. The medicine term is 2-100 characters; both finite coordinates are required together. Radius values are 5/10/25/50 km (default 10); page size is fixed at eight. Search requires no login and consumes no account session. This one read-only POST is exempt from the account-origin check so visitor coordinates can stay out of request URLs. The usual API limits plus a public-search rate limit apply.

The Sequelize service uses parameterized MySQL queries, literal LIKE escaping, bounded results and one transaction for a consistent stock snapshot. Only published, unsuspended pharmacies with positive matching medicine quantities qualify. When coordinates are supplied, validated stored JSON map pins are ranked by a clamped Haversine distance and limited by radius. City/area searches match the published city or address and include unmapped stores. No distance is fabricated. Up to three matching public medicine names, packs and prices are shown per store; a wildcard storefront link opens the full matching inventory. Internal IDs, SKU values, stock quantities, business details and owner emails are not returned. Known initial-data pharmacies retain an explicit sample label.

The endpoint does not store or log visitor searches/coordinates. The landing proxy forwards no session cookies and marks responses no-store. Keep proxy/access logging configured to avoid request-body logging. Nearby results depend on owners saving a map pin; no external geocoder or IP-location service is used. Existing custom-domain and business authorization behavior is unchanged. No schema migration is required.

Run the API suite with `npm test`. For the real MySQL distance/visibility check, run the specific test file with `RUN_SEARCH_DB_TESTS=true` and the local `.env` settings:

```powershell
$env:RUN_SEARCH_DB_TESTS='true'
node --env-file=.env --test --test-isolation=none tests/medicine-search.integration.test.js
```

The integration check creates its fixtures inside one uncommitted transaction and always rolls it back. It does not publish persistent test stores or modify existing stock.

## India geography and partner applications

`src/data/india-geography.json` is an India-only snapshot copied read-only from the local `linkstack.in` catalog (`geo_countries`, `geo_states`, `geo_cities`). Source IDs and parent relationships are retained: India 101, Uttar Pradesh 4022. It includes 1 country, 36 states/union territories and 4,199 cities (618 in UP). The API never connects to the source database at runtime and no database credentials are bundled in JSON.

Initialization (`npm start`, `npm run dev`, or `npm run db:init`) creates the additive catalog tables `geo_country`, `geo_state`, `geo_city` and `partner_applications` if missing. A database advisory lock serializes catalog seeding; transaction-backed batches insert missing IDs only. Existing rows, local edits and local additions survive restarts. A partial catalog is repaired on restart. Business and Superadmin empty-data seed rules remain independent.

The landing footer links to `/become-a-partner`. Country and state are fixed to India / Uttar Pradesh, and `GET /public/partner-locations` supplies database-backed cities. `POST /public/partner-applications` validates location ancestry, phone, consent and work details; applicant-supplied review fields are forbidden. Set `LANDING_ORIGIN` to the exact public landing origin in production. The public intake is rate limited and supports idempotent retries using a UUID submission key. One application per email is accepted. Applications do not create login accounts or send notifications.

Only an active platform session may use `GET /platform/partner-applications` (optional `page`, `cityId`, `status`), `GET /platform/partner-applications/:id` and `PATCH /platform/partner-applications/:id`. The Superadmin Partner applications section supports manual review, status, private notes and interview times in IST. Updates require `expectedVersion`; stale changes return 409. Public callers and business-admin cookies cannot read or review applicants. No automated applicant ranking or selection is performed. Interview scheduling records a date/time only; contact applicants separately.

## Business store allowances

Business records have `store_limit` (default 1). Run `npm run db:migrate` before deploying this update; migration adds the column with default 1 without removing any stores or changing existing accounts. New self-registered, Superadmin-created and empty-database sample businesses start with a one-store allowance. Existing businesses with more stores retain them but cannot create more until approved.

Business `store.create` commands count all pharmacies belonging to the business, including the initial store, drafts and suspended branches. The Business row is locked before checking capacity and remains locked through creation; every command in a batch is checked within the same transaction. Over-limit batches roll back. Ordinary owners/managers cannot modify allowances.

Superadmin can open a pharmacy's View details and edit Business store allowance (1?1,000 total stores). This uses a platform-only `business.update` command with the business ID and expected revision, shares the same row lock as branch creation, increments the business revision and records an audit entry. Lowering a limit does not delete existing stores. Workspace state returns only the signed-in business's allowance to business accounts and all allowances to Superadmin.

At the limit, business Admin hides branch creation and directs owners to https://kemisto.com, contact@kemisto.com or +917007030885 for approval.

## Single current subscription catalog and activation requests

`src/config/subscription.js` is the canonical dashboard catalog (Kemisto Complete, INR 500 one-time registration per branch, promotional INR 0/month for 6 months for the first 1,000 stores, then INR 299/month per branch; no yearly option). Workspace state returns it as `data.subscriptionPlan`. Current store plan labels normalize to Kemisto Complete; new provisioned accounts and sample stores use that plan. Old tier names are rejected in new profile/provisioning/platform writes. Historical invoice amounts and labels are preserved, but an obsolete tier invoice cannot be confirmed to reactivate that tier.

The new owner-only business command `{ kind: "subscription.request", storeId, data: {} }` requests manual onboarding. It runs under the normal business revision/row lock, deduplicates open requests across all business branches and persists a support record visible in Superadmin > Subscriptions. Clients cannot supply prices or force a paid status. The reserved subscription subject cannot be injected using generic support creation by another role. Review records follow-up only. Payment collection, eligibility confirmation and activation of a paid period remain manual; no automated charges or first-1,000 allocation are implied.


## Phone verification by signup method (business Admin only)

Google signup always skips phone OTP, requires a valid Indian mobile number (+91 with 10 digits starting 6-9) and keeps phone verification dates null. Firebase identity is still verified on the server.

For password signup, set `REGISTRATION_PHONE_OTP_ENABLED=false` to create the business, first pharmacy, Owner and business session directly from `POST /auth/register`, with the usual phone validation, unique email/subdomain checks and Google token verification. No WhatsApp provider or OTP secret is required in this mode. Phone verification dates stay null; WhatsApp consent is never inferred. The response is HTTP 201 with `registrationComplete: true` and an HttpOnly business cookie, never a session token. `GET /auth/register/options` reports the password-signup mode. Admin always shows two steps and hides OTP consent for Google signup. Stale verify/resend requests are rejected while disabled.

Remove the setting or set it to `true` and restart API to restore WhatsApp OTP for password signup (including provider/secret configuration). The default is verification enabled. Superadmin authentication is unchanged. This does not mark existing phone numbers verified.


## Permanent QR inventory

`qr_codes` stores a unique random ten-character public code, optional pharmacy ID, Unassigned/Assigned/Disabled status, revision and assignment metadata. `qr_code_assignment_history` records generation, assignment, reassignment and disable/enable actions. No batch ID is required. New tables are added idempotently at startup or using `npm run db:migrate`; existing pharmacy QR settings are retained for compatibility but no longer control printed displays.

Superadmin-only endpoints: GET/POST `/platform/qr-codes`, PATCH `/platform/qr-codes/:code` with `{ revision, pharmacyId, disabled }`, GET `/:code/history`, GET `/:code/artwork`, and POST `/platform/qr-codes/print` with `{ codes: ["..."], layout: "A5" | "A4-1" | "A4-2" | "A4-4" }`. Generate uses `{ quantity: 1..100 }`; listing is searchable and paginated (25/page). Selection is limited to 100 unique codes. Mutations use row locks, revisions and transactional history. Print returns a vector PDF, never pharmacy-specific text.

Business users may only GET `/business/qr-codes?storeId=...`, GET `/business/qr-codes/:code/artwork` and POST `/business/qr-codes/print` for their own assigned codes. There is no business mapping endpoint. Realm-specific cookies and origin checks apply.

`GET /public/qr-codes/:code` returns only resolver state and the current published active branch URL. The landing app handles `/q/:code` with a non-cacheable 302. Redirect destinations are constructed from validated subdomains, not user-entered URLs. Disabled, unassigned, missing and unavailable destinations never redirect. No paid subscription state is fabricated or modified.

Install `qrcode pdfkit svg-to-pdfkit` in this API folder for artwork/PDF exports. Set `QR_PUBLIC_ORIGIN=https://kemisto.com` before printing production displays. Development default is `http://localhost:3000`; those displays cannot be used on customers' phones. Keep the public origin permanent after printing. `BASE_DOMAIN` and `STOREFRONT_ORIGIN` determine the current destination, including local ports.

PDFs: A5 one display/page; A4 one display (portrait), two displays (landscape) or four labels (portrait). Print at actual size, retain the quiet zone and scan-test a physical proof before a large print run. Test the MySQL flow with `QR_DB_INTEGRATION=1 node --env-file=.env --test --test-isolation=none tests/qr-codes.integration.test.js`; test records are rolled back.
