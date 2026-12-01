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
- **No SES.** The Lambda role (`hackathon-bedrock-lambda`) has no SES permission, and the account's SES would also be in sandbox mode (verified recipients only, 200 a day) until AWS grants production access.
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
