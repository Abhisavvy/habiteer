import "dotenv/config";
import { createHash } from "node:crypto";
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { testClient, signInTestUser, makeOtherUser, adminQuery, testUserId } from "./testClient";

/**
 * Live RLS checks for the P1a money tables (PLAN-money.md §9). Seeds through
 * adminQuery, asserts through PostgREST as real users. The same rules are
 * also exercised offline against the exact SQL; these confirm them on the
 * real Supabase project (default grants, PostgREST, auth.uid()).
 */
const REF = `rls-test-${Date.now()}`;
let me: string;

beforeAll(async () => {
  await signInTestUser();
  me = await testUserId();
  await adminQuery(
    `insert into transactions (user_id, direction, amount_paise, occurred_on, instrument, channel, source, ref)
     values ($1, 'debit', 2500, current_date, 'account', 'upi', 'sms', $2)`,
    [me, REF],
  );
});

afterAll(async () => {
  await adminQuery(`delete from transactions where ref like 'rls-test-%' or ref like 'forged-%'`);
  await adminQuery(`delete from ingest_tokens where user_id = $1 and label like '[TEST]%'`, [me]);
});

describe("money — transactions", () => {
  it("shows the owner their own row", async () => {
    const { data, error } = await testClient.from("transactions").select("ref").eq("ref", REF);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("hides the row from another signed-in user", async () => {
    const { client } = await makeOtherUser();
    const { data } = await client.from("transactions").select("ref").eq("ref", REF);
    expect(data).toHaveLength(0);
  });

  it("refuses a client insert, even for the client's own user_id", async () => {
    const { error } = await testClient.from("transactions").insert({
      user_id: me, direction: "debit", amount_paise: 100, occurred_on: "2026-12-01",
      instrument: "account", channel: "manual", source: "manual", ref: `forged-${Date.now()}`,
    });
    expect(error).not.toBeNull();
  });
});

describe("money — ingest tokens", () => {
  it("issues a token whose hash, not plaintext, is stored, and never exposes the table", async () => {
    const { data: token, error } = await testClient.rpc("fn_issue_ingest_token", { p_label: "[TEST] phone" });
    expect(error).toBeNull();
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    const stored = await adminQuery(`select token_hash from ingest_tokens where user_id = $1 and label = '[TEST] phone'`, [me]);
    expect(stored.rows[0].token_hash).toBe(createHash("sha256").update(token as string).digest("hex"));

    const { data: direct } = await testClient.from("ingest_tokens").select("*");
    expect(direct ?? []).toHaveLength(0);

    const { data: listed } = await testClient.rpc("fn_list_ingest_tokens");
    expect(listed.length).toBeGreaterThan(0);
    expect(Object.keys(listed[0])).not.toContain("token_hash");
  });

  it("refuses fn_ingest_touch to a signed-in user", async () => {
    const { error } = await testClient.rpc("fn_ingest_touch", { p_token_hash: "x", p_limit_per_hour: 1 });
    expect(error).not.toBeNull();
  });
});
