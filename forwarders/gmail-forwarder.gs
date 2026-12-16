/**
 * Habiteer — Gmail forwarder for HDFC Bank alert emails.
 *
 * Runs as a Google Apps Script inside the Gmail account that RECEIVES the
 * HDFC alerts. From 1 Jan 2027 HDFC sends no SMS for UPI payments of Rs.500 or
 * less, so this email path is the primary source for small payments.
 *
 * SETUP (once)
 * 1. Signed in to the alerts Gmail account, open https://script.google.com and
 *    create a new project. Replace Code.gs with this file.
 * 2. Project Settings -> Script Properties. Add:
 *      INGEST_URL    https://<project-ref>.supabase.co/functions/v1/ingest
 *      INGEST_TOKEN  a token issued for "Gmail" (npm run money:token); never paste it in code
 * 3. Select `setup` and press Run. Approve the permissions (read Gmail, connect
 *    to an external service). It creates a 5-minute trigger.
 * 4. Optional: run `startBackfill` to send the last 90 days, about 100 emails an hour.
 *
 * WHAT IT SENDS: emails from an hdfcbank address, as {source, sender, body,
 * receivedAt}. Emails whose SUBJECT mentions an OTP or password stay in Gmail.
 * The body is not filtered here: alert footers often say "never share your
 * OTP", and filtering on that would drop real payments. The server keeps only
 * the matched alert text and withholds any unrecognised message that looks
 * like it carries a code. The server also dedupes, so re-sending is safe.
 */

var QUERY_BASE = "from:hdfcbank";
var SENSITIVE_SUBJECT = /\botp|\bone[\s-]?time\s+(?:pass(?:word|code)|pin)\b|\bpass(?:word|code)\b|\bverification\s+code\b/i;
var MAX_BODY_CHARS = 19000;           // the server accepts 20,000; the alert itself is near the top
var MAX_ATTEMPTS = 3;                 // a message failing with 5xx this often is logged and skipped
var SENT_IDS = "SENT_IDS";            // JSON array of recently handled message IDs, newest last
var SENT_IDS_KEEP = 400;              // about two days of alerts, well under the 9 KB property limit
var ATTEMPTS = "ATTEMPTS";            // JSON map of message ID -> failed attempts
var BACKFILL_CURSOR = "BACKFILL_DAY"; // yyyy/MM/dd of the next day to backfill
var BACKFILL_PER_RUN = 100;           // stays under the server's 120-per-hour limit

/** Creates the 5-minute trigger. Safe to run again. */
function setup() {
  deleteTriggers_("forward");
  ScriptApp.newTrigger("forward").timeBased().everyMinutes(5).create();
  Logger.log("Forwarding every 5 minutes.");
}

/** Sends every HDFC email from the last two days that has not been handled yet, oldest first. */
function forward() {
  withLock_(function () {
    var result = sendAll_(collect_(QUERY_BASE + " newer_than:2d"), Infinity);
    if (result.handled) Logger.log("Handled " + result.handled + " email(s).");
  });
}

/** Starts sending the last `days` days of HDFC emails in hourly batches. */
function startBackfill(days) {
  var n = Number(days) || 90;
  var start = new Date(Date.now() - n * 86400000);
  PropertiesService.getScriptProperties().setProperty(BACKFILL_CURSOR, ymd_(start));
  deleteTriggers_("backfillStep");
  ScriptApp.newTrigger("backfillStep").timeBased().everyHours(1).create();
  backfillStep();
}

/**
 * One backfill batch: whole days from the cursor, up to BACKFILL_PER_RUN
 * emails. Messages already handled are skipped without a request, so a day
 * interrupted by the limit resumes where it stopped instead of resending.
 */
function backfillStep() {
  withLock_(backfillStepLocked_);
}

function backfillStepLocked_() {
  var props = PropertiesService.getScriptProperties();
  var cursor = props.getProperty(BACKFILL_CURSOR);
  if (!cursor) return deleteTriggers_("backfillStep");
  var day = parseYmd_(cursor);
  var today = new Date();
  var budget = BACKFILL_PER_RUN;

  while (day < today && budget > 0) {
    var next = new Date(day.getTime() + 86400000);
    var batch = collect_(QUERY_BASE + " after:" + ymd_(day) + " before:" + ymd_(next), day, next);
    var result = sendAll_(batch, budget);
    budget -= result.requests;
    if (!result.complete) break; // throttled, failing or out of budget: resume this day next hour
    day = next;
    props.setProperty(BACKFILL_CURSOR, ymd_(day));
  }

  if (day >= today) {
    props.deleteProperty(BACKFILL_CURSOR);
    deleteTriggers_("backfillStep");
    Logger.log("Backfill complete.");
  }
}

/**
 * Messages matching `query`, oldest first. Search returns whole threads, so
 * when a window is given, messages outside [from, to) are dropped.
 */
function collect_(query, from, to) {
  var out = [];
  GmailApp.search(query, 0, 200).forEach(function (thread) {
    thread.getMessages().forEach(function (m) {
      if (!/hdfcbank/i.test(m.getFrom())) return;
      if (from && (m.getDate() < from || m.getDate() >= to)) return;
      out.push(m);
    });
  });
  return out.sort(function (a, b) { return a.getDate() - b.getDate(); });
}

/**
 * Posts messages in order, skipping ones already handled, until `limit`
 * requests are made. Outcomes:
 * - 2xx: handled.
 * - 400 / 413: permanent for this message. Logged and marked handled.
 * - 401: the token is bad. Throws, so the run shows as failed.
 * - 429 or 5xx: stop and retry next run. After MAX_ATTEMPTS failures of one
 *   message it is logged and skipped, so one bad message cannot block the rest.
 * Returns how many were handled, how many requests were made, and whether
 * every message in the list ended up handled.
 */
function sendAll_(messages, limit) {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty("INGEST_URL");
  var token = props.getProperty("INGEST_TOKEN");
  if (!url || !token) throw new Error("Set INGEST_URL and INGEST_TOKEN in Script Properties.");

  var sent = JSON.parse(props.getProperty(SENT_IDS) || "[]");
  var sentSet = {};
  sent.forEach(function (id) { sentSet[id] = true; });
  var attempts = JSON.parse(props.getProperty(ATTEMPTS) || "{}");

  var handled = 0;
  var requests = 0;
  var complete = true;

  for (var i = 0; i < messages.length; i++) {
    var m = messages[i];
    var id = m.getId();
    if (sentSet[id]) continue;
    if (requests >= limit) { complete = false; break; }

    if (SENSITIVE_SUBJECT.test(m.getSubject())) {
      markHandled_(sent, sentSet, id);
      handled++;
      continue;
    }

    requests++;
    var res = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: { "x-ingest-token": token },
      payload: JSON.stringify({
        source: "email",
        sender: m.getFrom(),
        body: m.getPlainBody().slice(0, MAX_BODY_CHARS),
        receivedAt: m.getDate().toISOString(),
      }),
      muteHttpExceptions: true,
    });
    var code = res.getResponseCode();

    if (code === 401) {
      save_(props, sent, attempts);
      throw new Error("Habiteer rejected the token. Issue a new one and update INGEST_TOKEN.");
    }
    if (code === 429 || code >= 500) {
      attempts[id] = (attempts[id] || 0) + 1;
      if (attempts[id] < MAX_ATTEMPTS) { complete = false; break; }
      Logger.log("Skipping " + m.getDate().toISOString() + " after " + attempts[id] + " failures (HTTP " + code + ").");
    } else if (code >= 400) {
      Logger.log("Server refused the email from " + m.getDate().toISOString() + " (HTTP " + code + "). Skipped.");
    }
    delete attempts[id];
    markHandled_(sent, sentSet, id);
    handled++;
  }

  save_(props, sent, attempts);
  return { handled: handled, requests: requests, complete: complete };
}

function markHandled_(sent, sentSet, id) {
  sent.push(id);
  sentSet[id] = true;
}

function save_(props, sent, attempts) {
  props.setProperty(SENT_IDS, JSON.stringify(sent.slice(-SENT_IDS_KEEP)));
  props.setProperty(ATTEMPTS, JSON.stringify(attempts));
}

/** The 5-minute and hourly triggers share Script Properties; one runs at a time. */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return; // the other trigger is running; the next tick catches up
  try {
    fn();
  } finally {
    lock.releaseLock();
  }
}

function deleteTriggers_(handler) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === handler) ScriptApp.deleteTrigger(t);
  });
}

function ymd_(d) {
  return Utilities.formatDate(d, "Asia/Kolkata", "yyyy/MM/dd");
}

/** "yyyy/MM/dd" as midnight IST. */
function parseYmd_(s) {
  return new Date(s.replace(/\//g, "-") + "T00:00:00+05:30");
}
