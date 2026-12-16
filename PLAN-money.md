# PLAN-money.md — P1a: money capture

**Status: awaiting `GO`.** No code is written until you approve.
Design context: the "Habiteer Seasons" doc. This file covers only P1a.

---

## 1. Goal

Every bank debit for both of you reaches Habiteer with no typing.
P1a builds the ledger and the capture pipes. Triage, sharing and the game layer come after.

## 2. What changed since the design doc

HDFC stops SMS alerts for UPI payments of ₹500 or less from 1 January 2027.
Email alerts continue for every amount.
31 of the 36 debits in the sample screenshots were ₹500 or less.

So email becomes the primary source, and SMS becomes the instant path for payments over ₹500.
Both sources carry the same bank reference, so the same payment arriving twice is stored once.

The card alert email is also the better record.
Its date carries the year.
Its masked payee keeps one asterisk per hidden character, so the length of the merchant's UPI ID survives. The SMS collapses the mask to a single `*`.
The alerts do not arrive in the work Gmail, so the Gmail script runs in the personal account that receives them.

## 3. Scope

**In P1a**
1. Ledger tables, RLS and RLS tests.
2. A pure TypeScript parser for HDFC SMS and HDFC card alert emails, test-first against the 46 fixtures already in `src/features/money/parse/__tests__/fixtures/` (43 SMS in `hdfc-sms.ts`, 3 emails in `hdfc-email.ts`).
3. An `ingest` Edge Function that both forwarders post to.
4. Two forwarders: a MacroDroid macro for SMS and a Google Apps Script for Gmail.
5. A one-time import of the old expense sheet as history.
6. A store for messages no parser understood, so nothing is lost while parsers catch up.

**Not in P1a**
- The triage screen, payee-rule UI and the "Sort the loot" habit (P1b).
- Household sharing and the two-member group lock (P1b). Until then every row is visible only to its owner.
- The savings-account email parser. It lands the day a sample arrives. Until then those emails wait in the unparsed store and get re-parsed.
- Upcoming-autopay notices. The parser recognises them and P1a drops them.

## 4. Data model

All money is integer paise.

| Table | Columns that matter |
| --- | --- |
| `categories` | owner (user or group), name, color, kind (`expense`, `fixed`, `saving`, `transfer`), default visibility |
| `budgets` | owner, category, amount_paise, period (`month`), kind (`fixed`, `variable`, `fun`) |
| `transactions` | user_id, group_id (null in P1a), direction (`debit`/`credit`), amount_paise, occurred_on, date_approx, instrument (`account`/`card`/`cash`/`unknown`), last4, channel, payee_raw, payee_key, category_id, status (`inbox`/`confirmed`/`transfer`/`ignored`), visibility, source (`sms`/`email`/`sheet`/`statement`/`manual`), ref, refund_of_ref, note, paid_by_label, raw_body, raw_expires_at |
| `payee_rules` | owner, match_key, category_id, is_transfer, hits |
| `ingest_tokens` | user_id, label, token_hash, created_at, last_used_at, revoked_at |
| `unparsed_messages` | user_id, source, sender, body, received_at, expires_at |

- `transactions` is unique on (user_id, ref, direction). The SMS and the email for one payment collapse to one row.
- A refund's ref is `refund:<original RRN>:<date>:<amount>`, with the original RRN kept in `refund_of_ref`. Two partial refunds of one payment stay two rows.
- A NEFT credit's ref is `neft:<id>:<date>:<amount>`, because the ID is not proven unique across months. Next month's salary is never taken for a duplicate.
- `raw_body` holds only the matched alert text, never the whole message.
- `raw_body` and `unparsed_messages.body` are deleted after 30 days, for every user. The sweep runs on every ingest call whatever the token's state, and daily through pg_cron when that extension is enabled.
- Backups skip `unparsed_messages`, `raw_body` and token hashes. Full account numbers are never stored.

**RLS**
- A user reads only their own rows in every table above.
- The client never inserts into `transactions`. Writes come from the Edge Function (service role) and, in P1b, from triage RPCs.
- The client can list its own ingest tokens by label and dates. It can never read `token_hash`.

## 5. Parser

Lives in `src/features/money/parse/`, with zero dependencies and no `@/` imports, so the Edge Function can use a generated copy.

1. **Recognise first, then guard what is left.** A recognised alert keeps only its matched text as `evidence`, so a footer that mentions OTPs can neither leak nor drop a real payment. An unrecognised message that mentions an OTP, a one-time password or PIN, a password, a passcode or a verification code is withheld: a placeholder row is kept and its text is not.
2. **Normalise.** Collapse all whitespace, so line breaks and the bank's double spaces stop mattering.
3. **Match one of the known formats.**

| Format | Example opening | Result |
| --- | --- | --- |
| UPI sent | `Sent Rs.83.00 From HDFC Bank A/C *…` | debit, account |
| UPI autopay | `UPI Mandate: Sent Rs.149.00 from HDFC Bank A/c …` | debit, account |
| Card on UPI | `Txn Rs.247.00 On HDFC Bank Card …` | debit, card |
| Card on UPI, email | `Rs.100.00 has been debited from your RuPay Credit Card (ending …)` | debit, card |
| NEFT credit | `Update! INR 1,05,000.00 deposited in …` | credit, account; ref adds date and amount |
| Card refund | `Alert! Rs. 241 refunded by UPICC-…` | credit, card; ref adds date and amount |
| Autopay notice | `E-Mandate! Rs.399.00 will be deducted on …` | upcoming, dropped |
| Declined | `UPI Transaction Declined …` | ignored |
| Bank notice | `Update! From 1 Jan 2027 …` | ignored, checked after every payment format |

4. **Dates.** `dd/mm/yy`, `dd-MON-yy` and `dd/MON/yyyy` parse directly. Card SMS send `dd-mm` with no year, so the year comes from the receive time. A `31-12` received on 1 January belongs to the previous year.
5. **Amounts.** `Rs.300.14`, `Rs. 241` and `INR 1,05,000.00` (lakh commas) all parse to paise. A zero amount is rejected.
6. **Unknown format.** The parser returns null and the message goes to `unparsed_messages`.
7. **Payee key.** A masked UPI ID becomes `mask:<hidden length>:<visible tail>`, for example `mask:6:7731@ybl`. The SMS form has no length, so it becomes `mask:?:LINE@ybl`. When an SMS and an email describe one payment, the email's payee wins, because it is more specific.

## 6. Ingest function

`POST /functions/v1/ingest`, deployed with `--no-verify-jwt`, because the forwarders have no user session.

1. Hash the `x-ingest-token` header and look it up. The retention sweep runs first, for every user. No active token means 401.
2. Cap each token at 120 messages an hour. Over the cap means 429.
3. Check the sender against the allowlist (`HDFCBK` for SMS; an `hdfcbank` domain for email). Anything else is `rejected_sender`, and nothing is stored.
4. Parse. A new payment is stored as its matched text. A payee-rule match sets its category and status `confirmed`; otherwise it lands as `inbox`.
5. A second alert for a stored payment merges into it: the more specific payee wins, and a row still in the inbox is filed if the better payee matches a rule. A lost insert race merges the same way.
6. An unrecognised message goes to `unparsed_messages`. One that trips the guard is kept only as a placeholder.
7. Every answer is 200 with a status (`stored`, `duplicate`, `unparsed`, `dropped`, `ignored`, `upcoming`, `rejected_sender`), or 400, 401, 413, 429. The function never returns stored data. Bodies over 64 KB are refused while streaming.

The service-role key exists only in the function's environment.
`scripts/sync-edge-shared.ts` copies the parser into `supabase/functions/_shared/`, the same generated-file pattern as `generated/constants.sql`.
`tsconfig.json` excludes `supabase/functions`, because Deno code fails the app's type-check.

## 7. Forwarders

**MacroDroid (each phone)** — steps in `forwarders/MACRODROID.md`.
- Trigger: SMS received from any sender containing `HDFCBK`.
- Constraint: message text does not mention an OTP, a one-time password or PIN, a password, a passcode or a verification code.
- Action: HTTP POST of sender and body as form fields, with that phone's ingest token. Form fields, because an SMS with a line break or a quote breaks a JSON template.
- MIUI: Autostart on, battery set to No restrictions.

**Gmail (the account that receives HDFC alerts)** — `forwarders/gmail-forwarder.gs`.
- A time trigger every 5 minutes sends every HDFC email from the last two days that it has not handled yet. It tracks message IDs, so an email indexed late is still sent.
- Only an email whose subject mentions an OTP or password stays in Gmail. The body is not filtered, because alert footers often warn about OTPs.
- A 429 or 5xx stops the run and retries next time; after three failures that email is logged and skipped. A 400 or 413 is logged and skipped at once. A 401 fails the run.
- `startBackfill` sends the last 90 days at about 100 emails an hour.
- The token lives in Script Properties, never in the source.

## 8. Sheet import

`npm run import:sheet -- <xlsx> --map "Name=email,…" --until YYYY-MM-DD [--apply]`. The file stays outside the repo.

- Expense rows become `source = sheet`, status `confirmed`, `date_approx = true`.
- Dates are approximate because some rows were entered with forwarded dates. 56 of 235 rows sit on the 1st of a month.
- Sheet rows never count toward a baseline. Bank statements set the baseline.
- Rows in the sheet's card-bill category become `transfer`, so card spending is not counted twice.
- `--map` sends each row to the account of the person in its "Paid by" column. A payer not in the map is skipped and counted, and can be imported later by re-running with them added.
- `--until` is required with `--apply`. Set it to the start of the bank-alert history, or a payment in both the sheet and the alerts counts twice.
- Each row gets a stable hash as its ref, so re-running the import changes nothing.
- Categories and budgets come across as they are. Their mapping is reviewed by the owner before the import runs.

## 9. Tests (red first)

- One parser test per fixture, 46 in all.
- Payee keys: the email and SMS forms of masked IDs, and the email payee winning a merge.
- Normalisation: lakh commas, `Rs. 234`, whitespace, every date shape, the year boundary.
- Guard: OTP words in any case and position.
- Dedupe: an SMS then an email for one payment makes one row. A refund makes a second row.
- RLS on the live database, in the `rpc.test.ts` pattern: a stranger reads nothing from any new table; the client cannot insert into `transactions`; `token_hash` is never readable.
- Ingest core: the handler is a pure function with the database injected, so Vitest covers every branch. One live smoke test runs after deploy.

## 10. Files

**New**
- `src/features/money/parse/{normalize,guard,payeeKey,hdfcSms,hdfcEmail,index}.ts`
- `src/features/money/parse/__tests__/{normalize,guard,payeeKey,hdfcSms,hdfcEmail}.test.ts`
- `src/features/money/parse/__tests__/fixtures/hdfc-sms.ts` and `hdfc-email.ts` (written)
- `src/features/money/constants.ts`
- `src/features/money/ingest/handler.ts`, its tests, and `src/features/money/edge.ts`
- `supabase/functions/ingest/index.ts`, `supabase/functions/ingest/deno.json`, `supabase/functions/_shared/money.js` (generated)
- `scripts/sync-edge-shared.ts`, `scripts/deploy-edge.ts`, `scripts/import-sheet.ts`, `scripts/money-token.ts`, and tests for the import, the bundle and the Gmail script
- `forwarders/gmail-forwarder.gs`, `forwarders/MACRODROID.md`
- `src/lib/db/__tests__/money.test.ts` (live RLS checks)

**Changed**
- `src/lib/db/schema.ts`, `src/lib/db/rls.sql`, `src/lib/db/rpc.sql`
- `src/lib/db/__tests__/testClient.ts` (an `adminQuery` seeding helper)
- `scripts/backup.ts` (skips raw bank text and token hashes)
- `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `package.json` (scripts `edge:sync`, `edge:deploy`, `import:sheet`, `money:token`; `esbuild` and `exceljs` as dev dependencies)
- `PROGRESS.md`

## 11. Needed from the owner

1. `GO`.
2. One savings-account UPI alert email, such as today's ₹24 or ₹12 payment. Tap the sender name in it so the address shows.
3. The second person's bank and 10–20 of their bank SMS.
4. Full samples of a UPI credit, a credit card bill payment and an ATM withdrawal, if you use one.
5. Run `npx supabase login` once on the Mac. Then `npm run edge:deploy`.
6. Issue forwarder tokens with `npm run money:token -- issue --user-email <email> --label "<label>"`.

## 12. Known limits

- Card-on-UPI alerts mask the merchant to its last four characters. `*LINE@ybl` can be Zepto, Swiggy or any merchant whose ID ends in "ONLINE". The email adds the hidden length, which separates most of them. Rules key on the full payee key and never on the domain alone, and triage catches the misses.
- Gateways such as `*payu@` hide the real merchant completely. Those payments always need one tap.

## 13. Changes after the independent review

The review ran before anything was deployed. Each change below has a test.

- The OTP guard no longer runs on recognised alerts, because a footer warning about OTPs would have dropped every email alert. Recognised alerts now store only their matched text.
- Refund and NEFT refs gained date and amount, because a second partial refund or next month's salary would have been taken for a duplicate.
- The 30-day sweep now covers every user and runs before the token checks, because a revoked or idle token used to leave raw text in place forever.
- The sheet import gained `--map` and a required `--until`, because it put every row in one account and could double-count against the alert history.
- Bank notices are checked after payment formats, and zero amounts are rejected.
- A lost SMS/email race now merges the payee, and a better payee can file an inbox row under a rule.
- The Gmail script tracks message IDs, caps retries per email, skips permanent errors and keeps backfill to each day's own messages.
- Fixtures lost the remaining personal details: amounts shifted, times rounded, subscription merchants and names replaced.
- Request bodies are capped while streaming, and `npm run money:token` issues tokens, since Google sign-in leaves no session for the SQL function.
