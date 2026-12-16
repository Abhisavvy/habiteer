import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

/**
 * Runs forwarders/gmail-forwarder.gs in a Node VM with fakes for the Apps
 * Script services it uses, so its retry, dedupe and backfill behaviour is
 * tested without Google.
 */
const SOURCE = readFileSync(join(realpathSync(__dirname), "../../forwarders/gmail-forwarder.gs"), "utf8");

type FakeMsg = { id: string; date: Date; from: string; subject: string; body: string };

let props: Map<string, string>;
let posted: { id: string; payload: { source: string; sender: string; body: string; receivedAt: string } }[];
let respond: (body: string) => number;
let threads: FakeMsg[][];
let logs: string[];
let ctx: vm.Context;

function load() {
  const toMsg = (m: FakeMsg) => ({
    getId: () => m.id, getDate: () => m.date, getFrom: () => m.from, getSubject: () => m.subject, getPlainBody: () => m.body,
  });
  ctx = vm.createContext({
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props.get(k) ?? null,
        setProperty: (k: string, v: string) => void props.set(k, v),
        deleteProperty: (k: string) => void props.delete(k),
      }),
    },
    UrlFetchApp: {
      fetch: (_url: string, opts: { payload: string }) => {
        const payload = JSON.parse(opts.payload);
        const m = threads.flat().find((x) => x.body.startsWith(payload.body.slice(0, 20)) && x.date.toISOString() === payload.receivedAt)!;
        posted.push({ id: m.id, payload });
        const code = respond(payload.body);
        return { getResponseCode: () => code };
      },
    },
    GmailApp: { search: () => threads.map((t) => ({ getMessages: () => t.map(toMsg) })) },
    Logger: { log: (s: string) => void logs.push(s) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => undefined }) },
    ScriptApp: {
      getProjectTriggers: () => [],
      deleteTrigger: () => undefined,
      newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => undefined }), everyHours: () => ({ create: () => undefined }) }) }),
    },
    Utilities: {
      formatDate: (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10).replace(/-/g, "/"),
    },
  });
  vm.runInContext(SOURCE, ctx);
}

const at = (iso: string) => new Date(iso);
const alert = (id: string, iso: string, extra: Partial<FakeMsg> = {}): FakeMsg => ({
  id, date: at(iso), from: "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>", subject: "UPI txn alert", body: `alert ${id}`, ...extra,
});

beforeEach(() => {
  props = new Map([["INGEST_URL", "https://example.test/functions/v1/ingest"], ["INGEST_TOKEN", "t".repeat(64)]]);
  posted = [];
  logs = [];
  respond = () => 200;
  threads = [];
  load();
});

const forward = () => vm.runInContext("forward()", ctx);

describe("forward", () => {
  it("sends unhandled HDFC emails oldest first, then never again", () => {
    threads = [[alert("b", "2026-12-15T10:00:00Z")], [alert("a", "2026-12-15T09:00:00Z")]];
    forward();
    expect(posted.map((p) => p.id)).toEqual(["a", "b"]);
    expect(posted[0].payload).toMatchObject({ source: "email", receivedAt: "2026-12-15T09:00:00.000Z" });
    forward();
    expect(posted).toHaveLength(2);
  });

  it("sends a late-indexed older email that a watermark would have skipped", () => {
    threads = [[alert("new", "2026-12-15T10:00:00Z")]];
    forward();
    threads.push([alert("late", "2026-12-15T08:00:00Z")]);
    forward();
    expect(posted.map((p) => p.id)).toEqual(["new", "late"]);
  });

  it("ignores non-HDFC senders in the same thread", () => {
    threads = [[alert("a", "2026-12-15T09:00:00Z"), alert("x", "2026-12-15T09:05:00Z", { from: "someone@gmail.com" })]];
    forward();
    expect(posted.map((p) => p.id)).toEqual(["a"]);
  });

  it("keeps an email whose subject mentions an OTP in Gmail, but sends alerts whose body mentions one", () => {
    threads = [[
      alert("otp", "2026-12-15T09:00:00Z", { subject: "OTP for your transaction" }),
      alert("footer", "2026-12-15T09:05:00Z", { body: "alert footer. Never share your OTP." }),
    ]];
    forward();
    expect(posted.map((p) => p.id)).toEqual(["footer"]);
  });

  it("trims a huge body to 19,000 characters", () => {
    threads = [[alert("big", "2026-12-15T09:00:00Z", { body: "alert big " + "x".repeat(30_000) })]];
    forward();
    expect(posted[0].payload.body).toHaveLength(19_000);
  });

  it("stops at a 5xx and retries the same email next run", () => {
    threads = [[alert("a", "2026-12-15T09:00:00Z"), alert("b", "2026-12-15T09:05:00Z")]];
    respond = () => 503;
    forward();
    expect(posted.map((p) => p.id)).toEqual(["a"]);
    respond = () => 200;
    forward();
    expect(posted.map((p) => p.id)).toEqual(["a", "a", "b"]);
  });

  it("skips an email after three 5xx failures so it cannot block the rest", () => {
    threads = [[alert("bad", "2026-12-15T09:00:00Z"), alert("good", "2026-12-15T09:05:00Z")]];
    respond = (body) => (body.includes("bad") ? 500 : 200);
    forward();
    forward();
    forward();
    expect(posted.map((p) => p.id)).toEqual(["bad", "bad", "bad", "good"]);
    expect(logs.some((l) => l.includes("after 3 failures"))).toBe(true);
  });

  it("logs and moves past a 400", () => {
    threads = [[alert("a", "2026-12-15T09:00:00Z"), alert("b", "2026-12-15T09:05:00Z")]];
    respond = (body) => (body.includes(" a") ? 400 : 200);
    forward();
    expect(posted.map((p) => p.id)).toEqual(["a", "b"]);
    expect(logs.some((l) => l.includes("HTTP 400"))).toBe(true);
  });

  it("throws on 401 so the run shows as failed", () => {
    threads = [[alert("a", "2026-12-15T09:00:00Z")]];
    respond = () => 401;
    expect(() => forward()).toThrow(/rejected the token/);
  });
});

describe("backfill", () => {
  it("sends only each day's own messages, at most 100 per run, and resumes", () => {
    const day1 = Array.from({ length: 70 }, (_, i) => alert(`d1-${i}`, `2026-12-10T0${i % 9}:00:00Z`));
    const day2 = Array.from({ length: 70 }, (_, i) => alert(`d2-${i}`, `2026-12-11T0${i % 9}:00:00Z`));
    threads = [[...day1, ...day2]]; // one thread spanning both days, as Gmail can return
    // Pin "now" so the backfill window is exactly 10 and 11 Dec.
    vm.runInContext(`Date.now = function () { return ${at("2026-12-12T00:00:00+05:30").getTime()}; };`, ctx);
    props.set("BACKFILL_DAY", "2026/12/10");

    vm.runInContext("backfillStep()", ctx);
    expect(posted).toHaveLength(100);
    expect(new Set(posted.map((p) => p.id)).size).toBe(100);
    expect(props.get("BACKFILL_DAY")).toBe("2026/12/11");

    vm.runInContext("backfillStep()", ctx);
    expect(posted).toHaveLength(140);
    expect(new Set(posted.map((p) => p.id)).size).toBe(140);
  });
});
