import { describe, it, expect } from "vitest";
import { replayUnparsed, type UnparsedRecord } from "../replay-unparsed";
import type { IngestStore, PayeePatch, TransactionRow, UnparsedRow } from "../../src/features/money/ingest/handler";
import { WITHHELD_BODY } from "../../src/features/money/ingest/handler";

const USER = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-16T10:00:00Z");
const SENDER = "HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>";
const DEBIT =
  "Greetings from HDFC Bank!\nRs.139.00 is debited from your account ending 4321 towards VPA \npaytmqr1example@ptys (Sample Sweets) on 16-09-26.\nUPI transaction reference no.: 600000000201.";

/** Minimal in-memory store. Records unparsed inserts so the test can prove the replay never adds any. */
class MemoryStore implements IngestStore {
  txns: (TransactionRow & { id: string })[] = [];
  unparsedInserts: UnparsedRow[] = [];
  async touchToken(): Promise<never> { throw new Error("the replay must not touch tokens"); }
  async findRule() { return null; }
  async findTransaction(userId: string, ref: string, direction: "debit" | "credit") {
    const t = this.txns.find((x) => x.userId === userId && x.ref === ref && x.direction === direction);
    return t ? { id: t.id, payeeRaw: t.payeeRaw, status: t.status, matchKeys: t.matchKeys } : null;
  }
  async insertTransaction(row: TransactionRow) { this.txns.push({ ...row, id: `t${this.txns.length + 1}` }); return "inserted" as const; }
  async updatePayee(id: string, patch: PayeePatch) { Object.assign(this.txns.find((x) => x.id === id)!, patch); }
  async insertUnparsed(row: UnparsedRow) { this.unparsedInserts.push(row); }
}

const row = (id: string, body: string, sender = SENDER): UnparsedRecord => ({
  id, userId: USER, source: "email", sender, body, receivedAt: "2026-09-16T09:42:00+05:30",
});

describe("replayUnparsed", () => {
  it("stores what the parser now knows and lists those rows for deletion", async () => {
    const store = new MemoryStore();
    const result = await replayUnparsed([row("u1", DEBIT)], store, NOW);
    expect(store.txns).toHaveLength(1);
    expect(store.txns[0]).toMatchObject({ userId: USER, ref: "600000000201", payeeKey: "vpa:paytmqr1example@ptys" });
    expect(result.resolved).toEqual(["u1"]);
    expect(result.counts).toMatchObject({ stored: 1 });
  });

  it("lists newsletters for deletion without storing anything", async () => {
    const store = new MemoryStore();
    const result = await replayUnparsed(
      [row("u2", "Hello, You can view the newsletter by clicking here.", "HDFC Bank <information@hdfcbank.bank.in>")], store, NOW);
    expect(store.txns).toHaveLength(0);
    expect(result.resolved).toEqual(["u2"]);
    expect(result.counts).toMatchObject({ ignored: 1 });
  });

  it("keeps a still-unknown format and never writes a second unparsed row for it", async () => {
    const store = new MemoryStore();
    const result = await replayUnparsed([row("u3", "Something new from the bank")], store, NOW);
    expect(result.resolved).toEqual([]);
    expect(result.kept).toEqual(["u3"]);
    expect(store.unparsedInserts).toHaveLength(0);
  });

  it("skips withheld placeholders: there is no text to parse", async () => {
    const store = new MemoryStore();
    const result = await replayUnparsed([row("u4", WITHHELD_BODY)], store, NOW);
    expect(result.resolved).toEqual([]);
    expect(result.kept).toEqual(["u4"]);
  });

  it("counts a payment already stored from its SMS as a duplicate and still resolves the row", async () => {
    const store = new MemoryStore();
    await replayUnparsed([row("u5", DEBIT)], store, NOW);
    const second = await replayUnparsed([row("u6", DEBIT)], store, NOW);
    expect(store.txns).toHaveLength(1);
    expect(second.resolved).toEqual(["u6"]);
    expect(second.counts).toMatchObject({ duplicate: 1 });
  });
});
