# Bank balance (16 Dec)

Goal: Habiteer shows how much is in the bank account, and it matches the
bank. On 16 Dec it reconciled to the rupee: the 30 Nov statement's closing
balance plus every December payment came to what the bank showed.

## How the balance is worked out

- **Known balances.** `account_balances` rows: account last4, balance, the
  moment it was true (`as_of`), where it came from (`statement`, `you`, later
  `sms`), what Habiteer expected at that moment (`expected_paise`), so a
  correction shows its difference, and `covered_from`: the first day from
  which every payment on the account is stored (a statement check sets it).
- **Balance now** = the latest known balance + every payment on that account
  after its moment. Every status counts (transfers and "not spending" still
  move money). A payment's moment is its alert time; a statement or manual row
  has none, so it counts as the end of its day (IST).
- **Balance at any moment** (`balanceAt`): forward from the latest known
  balance before it; failing that, back from the earliest later known balance
  whose `covered_from` reaches it. Month ends come from this.
- Pure functions `accountBalance`, `balanceAt`, `monthEnds`, tested.

## Screens

1. **Money tab:** an "In your bank" card at the top: the balance, the account,
   and "as of" the last known balance with the count of payments since. Taps
   through to the Balance screen.
2. **Balance screen** (`/money/balance`): the balance; money in and out since
   the last known balance; those payments, latest first; "My bank shows ₹…" to
   save a new known balance, which shows the difference Habiteer had not seen;
   the balance at each of the last six month ends (those it can work out);
   the last few known balances with their differences.
3. **Past months on the Money tab:** switching to a past month shows the
   balance at that month's end.

## Order

Every payment list reads latest first (owner, 16 Dec): All payments, Big
payments, the Sort queue and the Balance screen. Within a day, an alert or a
manual entry orders by its time; a statement row has no time and goes last.

## Salary

The bank sends no email for a salary credit, only an SMS, which the SMS reader
already parses ("Update! INR … deposited … Avl bal INR …"). With the SMS
forwarder on, salary arrives as it lands and counts at once. No salary is
assumed on a date. Until the forwarder is on, the statement check brings it in.

## Statement check

`money:reconcile --apply` also saves the statement's closing balance as a known
balance at the end of its last day, covered from `--from` (or the first line).

## Data

Seed one known balance: the 30 Nov statement's closing balance at 23:59:59 IST,
covered from the day the earlier statement check stored lines from.

## Checks

- Unit tests for `accountBalance` and the moment rules; PGlite RLS test for
  `account_balances` (owner only, no update or delete of another's rows).
- tsc, unit suite, migration 0017 applied with rls in one transaction after a
  backup, live balance equals the reconciled figure plus anything since, month
  ends equal the statement's own running balance, web check of both
  screens, then the phone build.
