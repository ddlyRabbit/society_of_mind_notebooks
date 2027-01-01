# Local Dodo checkout tests for Notebooks

This is a separate, local Cloudflare Worker. The website build never copies this folder, the Pages API has no checkout route, and reaching the signup limit does nothing here. The only shared code change exports the existing Google Drive identity check. The sandbox reads no production database, changes no devices or free spots and cannot turn on sync in released apps.

The UI and account actions require an exact loopback origin. Testers use Google sign-in and an email allowlist. The server keys access by the same verified person ID as Notebooks. The Drive pass stays in memory and goes only to the sandbox and Google. The first checkout shares the tester's verified email and a random order reference with Dodo. Use test identities. The local database contains test order identifiers, checkout links while pending, and trial expiry. Keep it private and discard it after testing.

## Offline checks

From this directory with Node 22.13+ and npm, run `npm ci --ignore-scripts` and `npm test`. The tests exercise the SDK with simulated provider responses, SQLite and signed webhook fixtures. They need no Dodo credentials.

## Provider sandbox

1. In **Dodo test mode**, configure one recurring product every three months and one one-time product. Use USD base prices, country pricing with one India INR override, and no discounts, additional trial or purchasing-power adjustment. See `prices` in service.js for the amounts in cents and paise. Checkout checks those settings before opening a session.
2. Use a Google test account. The existing web OAuth client needs the exact localhost origin registered for this browser check. Use an authorized local origin and keep the production redirect rules unchanged.
3. Set the following values in an ignored `.dev.vars` inside this directory. Use test credentials only. Keep secrets out of commits, client scripts and screenshots.

```dotenv
BILLING_MODE=test_mode
TEST_ORIGIN=http://127.0.0.1:8797
TESTERS=your-test-account@example.test
BUSINESS_ID=
QUARTERLY_ID=
LIFETIME_ID=
DODO_PAYMENTS_API_KEY=
DODO_PAYMENTS_WEBHOOK_KEY=
```

4. With Wrangler 4, run `wrangler d1 execute notebooks-billing-sandbox --local --file=schema.sql` and `wrangler dev --local --ip 127.0.0.1 --port 8797`. Keep the local DB separate. Open the configured origin. Sign in, then select Purchase.
5. If testing webhook delivery, use a dedicated HTTPS relay that forwards only POST /webhook to this local instance, preserving the external host, body and signature headers. Set WEBHOOK_ORIGIN to that external origin. Do not expose the dev server or forward other routes. Subscribe to payment.succeeded, subscription lifecycle events, refund.succeeded and dispute events. Local status refresh also verifies provider records independently of callbacks.

## Acceptance checks

- Start a trial and sign in again in a different browser. The same account gets one calendar month, clamped at month end in UTC. No card, automatic charge or second trial.
- Check each region and plan with Dodo test methods. After returning, sign in with the same account and refresh. Return parameters alone never grant access. Try a second Google account and verify that it sees no purchase from the first.
- Verify cancellation at period end, recovery from payment failure, renewals, a full refund and disputed payments. Confirm the period, currency, tax and total in hosted checkout. Closing a link does not cancel a pending debit.
- Only the test portal can manage test subscriptions. A full refund on a lifetime order keeps the order for inspection and disables access. Use a fresh test account or reset the disposable database to start over.
- The next release decision is separate. No live keys, production webhook endpoint, production entitlement writes, or links from any app are included.
