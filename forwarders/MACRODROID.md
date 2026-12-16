# MacroDroid: forward bank SMS to Habiteer

One macro per phone. Each phone gets its own ingest token, so either can be revoked alone.
From 1 January 2027 HDFC sends SMS only for UPI payments over ₹500. Smaller payments arrive through the Gmail script (`gmail-forwarder.gs`); this macro is the instant path for the rest.

## 1. Get a token

On the Mac, in the repo:

```
npm run money:token -- issue --user-email <your Habiteer email> --label "My phone"
```

The token is printed once. Paste it straight into the macro and nowhere else.
`npm run money:token -- list --user-email <email>` shows your tokens; `revoke --id <id>` turns one off.

## 2. Build the macro

**Trigger**
- SMS Received → Any number → Any content.

**Action 1: If clause**, with both conditions (AND):
- The SMS sender magic text **matches regex** `.*HDFCBK.*`
- The SMS message magic text **does not match regex** `(?is).*(\botp|\bone[\s-]?time\s+(pass(word|code)|pin)\b|\bpass(word|code)\b|\bverification\s+code\b).*`

The second condition keeps one-time passwords on the phone. HDFC payment SMS carry no such wording, so no payment is lost; if a future SMS format adds an OTP warning footer, its payment still arrives through the Gmail script.

**Action 2 (inside the If): HTTP Request**
- Method: `POST`
- URL: `https://<project-ref>.supabase.co/functions/v1/ingest`
- Header: `x-ingest-token` = your token
- Body: **form fields** (`application/x-www-form-urlencoded`), not a JSON template:
  - `source` = `sms`
  - `sender` = the SMS sender magic text
  - `body` = the SMS message magic text

Use form fields because MacroDroid inserts the SMS text as-is. A message with a line break or a quote would break a JSON template; form fields are encoded for you.
Leave `receivedAt` out. The server uses the time the request arrives, which is seconds after the SMS.

**End If.**

Pick the magic text from MacroDroid's `…` button rather than typing tag names. Tag names vary between MacroDroid versions.

## 3. Keep MIUI from killing it

- Settings → Apps → MacroDroid → Autostart: **on**.
- Settings → Apps → MacroDroid → Battery saver: **No restrictions**.
- Lock MacroDroid in the recent-apps screen.

## 4. Test it

Send any small UPI payment over ₹500, or wait for the next one.
MacroDroid's log should show the HTTP request with response code 200.
The response body says what happened: `stored`, `duplicate`, `unparsed`, `ignored`, `dropped` or `rejected_sender`.

| Response | Meaning |
| --- | --- |
| 401 | The token is wrong or revoked. Issue a new one. |
| 429 | More than 120 messages this hour. It recovers by itself. |
| 400 | A field is missing. Check the three form fields. |
