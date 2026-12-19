# TrueAxis HQ — provider setup checklist for launch (2026-12-19)

The app degrades honestly when a provider is unset. To launch with real payments, email, SMS and AI, set the values below in the deployment environment (never in a tracked file). `.env.example` lists every variable.

## 1. Core (required before any real traffic)

| Variable | Value |
|---|---|
| `DATABASE_URL` | `mysql://user:pass@host:3306/dbname` (run `npx drizzle-kit migrate`; 96 migrations) |
| `JWT_SECRET` | Output of `openssl rand -hex 32`. The server refuses to boot in production without it. |
| `SITE_ORIGIN` | Public HTTPS origin, e.g. `https://trueaxishq.com`. Emails, links and Stripe/Google return URLs use it. |
| `STORAGE_DIR` | Durable volume path for uploads, e.g. `./data/storage` (not under `client/public`). |
| `BOOTSTRAP_INVITE_CODE` | One-time code to register the first owner account while zero accounts exist. Remove or rotate after setup. |
| `OWNER_EMAIL` | Where owner alert emails go (payment, proposal, booking alerts). |

## 2. Stripe (payments)

1. Start in test mode with `pk_test_…` and `sk_test_…` keys from the Stripe Dashboard (https://docs.stripe.com/keys). Use a restricted key only if it has the permissions this app needs.
2. Set `STRIPE_SECRET_KEY`. The webhook signing secret is separate.
3. Forward webhooks to the app path `/api/stripe/webhook` and copy the printed `whsec_…` into `STRIPE_WEBHOOK_SECRET`:
   ```sh
   stripe listen \
     --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,invoice.paid,invoice.payment_failed,customer.subscription.updated,customer.subscription.deleted,account.updated \
     --forward-to https://YOUR_ORIGIN/api/stripe/webhook \
     --forward-connect-to https://YOUR_ORIGIN/api/stripe/webhook
   ```
   In production, add the same endpoint (and Connect endpoint) in the Stripe Dashboard instead of the CLI (https://docs.stripe.com/cli/listen, https://docs.stripe.com/webhooks/signatures).
4. Connect payments: each workspace owner connects their own Stripe account from Integration Hub → Payments. Enable Stripe Connect on the platform account and make sure the Connect onboarding return/refresh URLs use your `SITE_ORIGIN` (https://docs.stripe.com/connect/webhooks).
5. Test cards (any future expiry, any CVC): success `4242 4242 4242 4242`; decline `4000 0000 0000 0002`; 3-D Secure `4000 0000 0000 3220` (https://docs.stripe.com/testing).
6. Flows to run once: public invoice pay link (full and partial), booking deposit, subscription checkout, and the webhook marking the invoice paid. Check the in-app bell shows "Invoice Paid" or "Partial Payment".

## 3. Email (SMTP)

1. Recommended for launch: Postmark transactional stream (`smtp.postmarkapp.com`, port `587` STARTTLS, or `2525`/`25`). Set:
   - `SMTP_HOST`, `SMTP_PORT=587`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (a verified domain sender), `OWNER_EMAIL`.
2. Verify the sending domain and publish the records the provider gives you (https://postmarkapp.com/developer/user-guide/send-email-with-smtp):
   - DKIM TXT record (unique host and key from the provider).
   - SPF on the Return-Path (Postmark uses a `pm_bounces` CNAME to `pm.mtasv.net`; do not add a second SPF TXT record on the From domain).
   - DMARC TXT at `_dmarc.yourdomain.com`, starting with `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com` (https://postmarkapp.com/support/article/892-what-is-dmarc).
3. Flows to run once: booking confirmation, proposal send, invoice paid receipt, password reset, contact/owner alert. Without SMTP these only log to the console.

## 4. Twilio SMS

1. Set `TWILIO_ACCOUNT_SID` (`AC…`), `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` in E.164 form (`+15125550100`) from a number with SMS capability (https://www.twilio.com/docs/messaging/quickstart).
2. Trial accounts: about 100 SMS units, 30-day limit, verified recipients only (up to five), sign-up country only, and Twilio-provided message templates (https://www.twilio.com/docs/usage/trials).
3. Production US traffic: register an A2P 10DLC Brand, then a Campaign, and attach the number to the campaign (https://www.twilio.com/docs/messaging/compliance/a2p-10dlc). Prepare business identity, opt-in wording, opt-out/help handling, and sample messages.
4. Flow to run once: booking with "text me my confirmation" ticked and a phone number, plus an SMS login code. Prepaid SMS credit is charged only after Twilio accepts the message.

## 5. AI features (assistant, follow-ups, Pulse, smart schedule)

Set a server-side key for any OpenAI-compatible endpoint:
- `AI_API_KEY`
- `AI_API_URL` — for Google Gemini use `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` (https://ai.google.dev/gemini-api/docs/openai); for OpenAI use `https://api.openai.com/v1/chat/completions`.
- `AI_API_MODEL` — the default is `gemini-2.5-flash`. New Google projects may not have access to 2.5 models; check the model list in AI Studio and set a model your key can use (https://ai.google.dev/gemini-api/docs/models). For OpenAI, check current models at https://platform.openai.com/docs/models.

Gemini has a free tier with per-model quotas (https://aistudio.google.com/rate-limit). OpenAI API billing is separate from ChatGPT and new API accounts use prepaid billing (https://help.openai.com/en/articles/8264644-setting-up-and-managing-prepaid-api-billing). Before launch, set a spend cap and check rate limits.

Flows to run once: AI chat, generate a follow-up draft, smart schedule suggestions, AI proposal text, invoice AI categorize, and expense scan. Without a key these now show a clear error toast instead of hanging.

## 6. Google Calendar (optional)

Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Add `<SITE_ORIGIN>/api/google-calendar/callback` as an authorized redirect URI in Google Cloud. Flow to run once: connect calendar and check the callback saves the token.

## 7. Post-setup smoke test

1. Register the first owner with `BOOTSTRAP_INVITE_CODE` on `/login`.
2. Add a booking handle and a service in Settings.
3. Book from `/book/<handle>` and confirm: in-app bell shows "New Booking", client gets the email/SMS.
4. Create and send a proposal, sign it from `/proposal/<token>`: invoice is created as Sent, owner bell shows "Proposal Signed", and the Pay now link opens Stripe Checkout.
5. Pay a partial amount with a Stripe test card; the webhook updates the balance and the bell shows "Partial Payment".
6. Ask the AI Assistant one question and generate one follow-up draft.
