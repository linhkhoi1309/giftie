# Refinement — known limits

Limits of the accounts and gift-email work (`2e53163`, 1/12/2026). Details are in SPEC.md §5.1, §5.21 and M0.

## Accounts and identity

- **Verification emails: about 50 per day.** Cognito sends sign-up and password-reset codes from its built-in sender (`COGNITO_DEFAULT`), which AWS caps at roughly 50 emails a day per account. Above that, sign-ups fail until the next day. Raising it needs SES, and the contest account can't give SES to Cognito or the Lambda without the organisers.
- **Codes may land in Spam.** They come from `no-reply@verificationemail.com` with no custom domain.
- **Email only.** There is no phone verification, MoMo identity linking, social sign-in, MFA, or account deletion.
- **The email can't be changed.** The email is the Cognito username and the userId in DynamoDB, so a different email means a new, empty account.
- **Demo accounts are hidden, not removed.** Khôi, Lan and Hùng still exist and can sign in with their username and the password in `src/shared/demo-accounts.json`. The login screen no longer offers them, so judges start from an empty account and won't see the seeded stories unless told how. They still use the public demo PIN `123456` until they set their own, and they are reset every night at 03:00.
- **New accounts start empty.** There are no people, occasions, funds or employees, so the group-gift, B2B and reminder demos need setting up by hand.
- **Shared limits.** Every new account gets the same 5,000,000₫ demo wallet, caps and three vouchers; the wallet is still simulated.
- **Anyone can sign up.** Self sign-up is open to anyone with the link. Each account can use the agent (40 turns an hour) within the account-wide limit of 10 concurrent Lambdas, so many sign-ups at once could crowd out judges.
- **PIN.**
  - **Lock:** 5 wrong PINs lock payments for 5 minutes.
  - **No reset by email:** a forgotten PIN can only be changed with the current one. A user who forgets it can't pay until it's cleared in the database.
  - **Reset demo data keeps it:** "Reset demo data" keeps the PIN but deletes everything else, People included.
- **Unconfirmed sign-ups stay in the pool.** Nothing cleans them up.

## Gift email

- **Off until a key is set.** Nothing is sent until someone runs `EMAIL_API_KEY=… EMAIL_FROM=… bash infra/setup.sh` in CloudShell. Until then, Order detail offers "Send by email" from the sender's own mail app.
- **Provider limits.**
  - **Brevo free:** 300 emails a day, from one verified sender address.
  - **Resend without a domain:** delivers only to the account owner's own address, so a verified domain is needed for real recipients.
- **Spam risk.** Emails come from a personal address through a third-party service, with no SPF/DKIM for a Giftie domain, so they may land in Spam.
- **Not every order sends one.**
  - The recipient must have an email saved before payment. Adding one later doesn't resend; use "Send by email".
  - **Not sent for:** group-fund purchases (auto-buy), bulk employee e-gifts (employees have no email), or orders paid before this release.
  - **One try, no retry:** a failed send is recorded as `failed` and not retried automatically.
- **No card link without a card.** A gift without one says what is coming but has no "Open your card" button.
- **No e-gift codes yet.** The email says an e-gift "is ready" but contains no code, because real e-gift codes aren't issued yet (simulated merchants).
- **Fixed format.** The language follows the sender's app language, not the recipient's, and the text is a fixed template that isn't written by the agent.
- **No unsubscribe or opt-out.** The sender is trusted to have the recipient's consent, so this needs a privacy review before real use (Decree 13/2023).

1. No real payments. The wallet is simulated (balance and ledger in DynamoDB). MoMo is only connected through the public test keys, and there's no real payment integration.
2. No real fulfilment. The catalog is seed data, merchants and delivery are simulated, and the "courier" is a rule that only HCM and HN get parcels. The Đà Nẵng bug showed the catalog data itself isn't reliable.
3. Capacity. The account allows only 10 Lambdas running at once, so about 10 simultaneous chats is the ceiling. The load test (B4.13) hasn't been run.
4. Accounts and identity. Sign-in goes through the demo persona buttons. There's no self-signup, verified phone or MoMo identity linking, or account recovery.
5. Operations. Partly done (1/12, `infra/monitoring.sh`): CloudWatch dashboard `giftie`, 14 alarms (Lambda errors and throttles, concurrency near the limit of 10, slow agent turns, failed turns, worker stopped, failed jobs, failed auto-buys, api 500s, gift email failures, DynamoDB throttles), metrics from the app's log lines, and 30-day log retention. Limits: the alarms notify nobody yet (no SNS topic or email; they only change colour on the dashboard), there is no on-call, no uptime check of the website from outside, and no request tracing (X-Ray). Still open: deploys are manual, via CloudShell tarballs, into a sandbox account that also holds the data. There's no staging environment, no backup or restore plan, and no CI pipeline.
6. Compliance. There's no privacy policy or consent flow for storing people's birthdays, addresses and notes, and no data-deletion path. Payments and KYC regulation for real money haven't been touched.
7. The agent is still probabilistic. The evals passed 27/27 this time, but every run today turned up a new intermittent failure. In production you'd need far more eval cases, monitoring of real conversations, and a human-review loop.