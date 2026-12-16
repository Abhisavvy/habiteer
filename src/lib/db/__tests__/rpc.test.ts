import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { beforeAll, afterAll, beforeEach, afterEach, describe, it, expect } from "vitest";
import { comboMultiplier } from "@/features/gamification/combo";
import { taskCoins } from "@/features/gamification/coins";
import { weekStart, monthStart, prevPeriodStart, prevDay } from "@/features/gamification/dates";
import { QUESTS, GOAL_STAKE_MAX } from "@/features/gamification/constants";
import {
  testClient,
  signInTestUser,
  makeTrackable,
  cleanupTrackable,
  cleanupLedgerByRefId,
  makeReward,
  cleanupReward,
  ledgerBalance,
  todayUTC,
  seedHistoricalCompletion,
  setFreezeBalance,
  getFreezeBalance,
  seedXp,
  makeOtherUser,
  makeGroup,
  cleanupGroup,
  makeSharedReward,
  cleanupSharedReward,
  updateProfile,
  getProfileCosmetics,
  resetCosmetics,
  cleanupQuests,
  sweepLedgerRow,
  fundCoins,
  cleanupPledges,
  seedPledge,
  getPledge,
  hasTitleGrant,
  sweepOrphanTestData,
} from "./testClient";

// Clear what a killed run left behind before anything else. Several tests
// assume the account starts at 0 XP (the level-boundary ones fund exactly to
// a level edge), and an orphan habit's completions would break that.
beforeAll(async () => {
  await signInTestUser();
  await sweepOrphanTestData();
}, 40000); // hooks default to 10s; the sweep is several round trips to Sydney

// freeze_tokens is global per-user mutable state, not scoped to any one
// trackable — reset it before every test so a leftover balance from an
// earlier test (or an earlier failed run) can never silently leak in.
// Tests that actually exercise freeze tokens set their own balance explicitly.
beforeEach(async () => {
  await setFreezeBalance(0);
});

describe("fn_complete_trackable — habit", () => {
  it("pays base xp/coins with streak 1 on a fresh habit", async () => {
    const t = await makeTrackable({ kind: "habit", difficulty: "easy", coinValue: 10 });
    try {
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.xp).toBe(10); // easy base, no combo
      expect(data.coins).toBe(10); // flat coin_value
      expect(data.streak_after).toBe(1);
      expect(data.level.level).toBeGreaterThanOrEqual(1);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("is idempotent — completing twice the same day doesn't double-pay", async () => {
    const t = await makeTrackable({ kind: "habit", difficulty: "medium", coinValue: 20 });
    try {
      const first = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(first.error).toBeNull();

      const { data: completions } = await testClient
        .from("completions")
        .select("id")
        .eq("trackable_id", t.id);
      expect(completions?.length).toBe(1);
      const completionId = completions![0].id;

      const { data: ledgerBefore } = await testClient
        .from("coin_ledger")
        .select("id")
        .eq("ref_id", completionId);
      expect(ledgerBefore?.length).toBe(1);

      const second = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(second.error).toBeNull();
      expect(second.data.xp).toBe(first.data.xp);
      expect(second.data.coins).toBe(first.data.coins);
      expect(second.data.streak_after).toBe(first.data.streak_after);

      const { data: completionsAfter } = await testClient
        .from("completions")
        .select("id")
        .eq("trackable_id", t.id);
      expect(completionsAfter?.length).toBe(1); // no duplicate row

      const { data: ledgerAfter } = await testClient
        .from("coin_ledger")
        .select("id")
        .eq("ref_id", completionId);
      expect(ledgerAfter?.length).toBe(1); // no duplicate ledger entry
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("applies the combo multiplier once a streak qualifies", async () => {
    const t = await makeTrackable({ kind: "habit", difficulty: "medium", coinValue: 20, createdAt: todayUTC(-10) });
    try {
      for (let i = 6; i >= 1; i--) {
        await seedHistoricalCompletion(t.id, todayUTC(-i), 20, 20, 7 - i);
      }
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(7);
      expect(data.xp).toBe(Math.round(20 * comboMultiplier(7))); // 30
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("skips unscheduled weekdays without breaking the streak", async () => {
    const todayDow = new Date(todayUTC() + "T00:00:00Z").getUTCDay();
    const t = await makeTrackable({
      kind: "habit",
      difficulty: "easy",
      weekdays: [todayDow],
      createdAt: todayUTC(-10),
    });
    try {
      // Prior occurrence of the same weekday is 7 days back; every day in between is unscheduled.
      await seedHistoricalCompletion(t.id, todayUTC(-7), 10, 10, 1);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(2);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("rejects completing an archived trackable", async () => {
    const t = await makeTrackable({ kind: "habit" });
    try {
      await testClient.from("trackables").update({ archived_at: new Date().toISOString() }).eq("id", t.id);
      const { error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).not.toBeNull();
    } finally {
      await cleanupTrackable(t.id);
    }
  });
});

describe("fn_complete_trackable — task", () => {
  it("pays the fixed task discount, no xp, and archives itself", async () => {
    const t = await makeTrackable({ kind: "task", difficulty: "hard" });
    try {
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.xp).toBe(0);
      expect(data.coins).toBe(taskCoins("hard")); // 26
      const { data: row } = await testClient.from("trackables").select("archived_at").eq("id", t.id).single();
      expect(row?.archived_at).not.toBeNull();
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("replaying a same-day task completion doesn't error on the archived guard", async () => {
    const t = await makeTrackable({ kind: "task", difficulty: "easy" });
    try {
      const first = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(first.error).toBeNull();
      const second = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(second.error).toBeNull();
      expect(second.data.coins).toBe(first.data.coins);
    } finally {
      await cleanupTrackable(t.id);
    }
  });
});

describe("fn_undo_completion", () => {
  it("reverses a habit completion and restores the balance", async () => {
    const t = await makeTrackable({ kind: "habit", difficulty: "easy", coinValue: 10 });
    try {
      const before = await ledgerBalance();
      await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      const afterComplete = await ledgerBalance();
      expect(afterComplete).toBe(before + 10);

      // capture before undo deletes the completions row — its id is the ledger ref_id
      const { data: preUndo } = await testClient.from("completions").select("id").eq("trackable_id", t.id);
      const completionId = preUndo![0].id;

      const { error } = await testClient.rpc("fn_undo_completion", { p_id: t.id });
      expect(error).toBeNull();

      const { data: completions } = await testClient.from("completions").select("id").eq("trackable_id", t.id);
      expect(completions?.length).toBe(0);

      const afterUndo = await ledgerBalance();
      expect(afterUndo).toBe(before);

      await cleanupLedgerByRefId(completionId);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("un-archives a task on undo", async () => {
    const t = await makeTrackable({ kind: "task" });
    try {
      await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      const { data: preUndo } = await testClient.from("completions").select("id").eq("trackable_id", t.id);
      const completionId = preUndo![0].id;

      await testClient.rpc("fn_undo_completion", { p_id: t.id });
      const { data: row } = await testClient.from("trackables").select("archived_at").eq("id", t.id).single();
      expect(row?.archived_at).toBeNull();

      await cleanupLedgerByRefId(completionId);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("errors when there's nothing to undo today", async () => {
    const t = await makeTrackable({ kind: "habit" });
    try {
      const { error } = await testClient.rpc("fn_undo_completion", { p_id: t.id });
      expect(error).not.toBeNull();
    } finally {
      await cleanupTrackable(t.id);
    }
  });
});

describe("fn_redeem_reward", () => {
  it("redeems with sufficient balance and deducts coins", async () => {
    const funding = await makeTrackable({ kind: "task", difficulty: "hard" }); // +26 coins
    const reward = await makeReward(10);
    try {
      await testClient.rpc("fn_complete_trackable", { p_id: funding.id });
      const before = await ledgerBalance();

      const { data, error } = await testClient.rpc("fn_redeem_reward", { p_id: reward.id });
      expect(error).toBeNull();
      expect(data.balance).toBe(before - 10);

      const { data: row } = await testClient.from("rewards").select("completed_at").eq("id", reward.id).single();
      expect(row?.completed_at).not.toBeNull();
    } finally {
      await cleanupReward(reward.id);
      await cleanupTrackable(funding.id);
    }
  });

  it("rejects redeeming with insufficient balance", async () => {
    const reward = await makeReward(999999);
    try {
      const before = await ledgerBalance();
      const { error } = await testClient.rpc("fn_redeem_reward", { p_id: reward.id });
      expect(error).not.toBeNull();
      const after = await ledgerBalance();
      expect(after).toBe(before); // no partial deduction
    } finally {
      await cleanupReward(reward.id);
    }
  });

  it("rejects redeeming the same reward twice", async () => {
    const funding = await makeTrackable({ kind: "task", difficulty: "hard" });
    const reward = await makeReward(5);
    try {
      await testClient.rpc("fn_complete_trackable", { p_id: funding.id });
      const first = await testClient.rpc("fn_redeem_reward", { p_id: reward.id });
      expect(first.error).toBeNull();
      const second = await testClient.rpc("fn_redeem_reward", { p_id: reward.id });
      expect(second.error).not.toBeNull();
    } finally {
      await cleanupReward(reward.id);
      await cleanupTrackable(funding.id);
    }
  });
});

describe("freeze tokens", () => {
  it("grants a token when a completion crosses a level boundary", async () => {
    // Level 5 starts at exactly 1369 total XP (sum of reqFor(1..4)). Fund the
    // user to 1359 via a throwaway trackable, then a 10-XP easy habit tips
    // the total to 1369 — crossing level 4 -> 5 exactly, granting 1 token.
    const funding = await makeTrackable({ kind: "habit", difficulty: "easy" });
    const t = await makeTrackable({ kind: "habit", difficulty: "easy" });
    await setFreezeBalance(0);
    try {
      await seedHistoricalCompletion(funding.id, todayUTC(-100), 1359, 0, 0);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.level.level).toBe(5);
      expect(data.freeze_tokens).toBe(1);
      expect(await getFreezeBalance()).toBe(1);
    } finally {
      await cleanupTrackable(t.id);
      await cleanupTrackable(funding.id);
    }
  });

  it("bridges a missed scheduled day when a token is available", async () => {
    const todayDow = new Date(todayUTC() + "T00:00:00Z").getUTCDay();
    const t = await makeTrackable({
      kind: "habit",
      difficulty: "easy",
      weekdays: [todayDow],
      createdAt: todayUTC(-20),
    });
    await setFreezeBalance(1);
    try {
      // Two occurrences back (14 days, since this habit only occurs on todayDow):
      // completed. One occurrence back (7 days): missed — the gap to bridge.
      await seedHistoricalCompletion(t.id, todayUTC(-14), 10, 10, 1);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(3); // -14 counted, -7 bridged, today counted
      expect(data.freeze_tokens).toBe(0); // the one token was spent
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("records the bridge, and spends nothing on the gap before a streak began", async () => {
    // Review batch 3. Done one occurrence back; the occurrence before that was
    // missed, with nothing done before it: that is where the streak began.
    const todayDow = new Date(todayUTC() + "T00:00:00Z").getUTCDay();
    const t = await makeTrackable({ kind: "habit", difficulty: "easy", weekdays: [todayDow], createdAt: todayUTC(-20) });
    await setFreezeBalance(1);
    try {
      await seedHistoricalCompletion(t.id, todayUTC(-7), 10, 10, 1);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(2);
      expect(data.freeze_tokens).toBe(1); // kept: no streak ran past the -14 gap
      const { data: bridges } = await testClient.from("freeze_bridges").select("bridged_on").eq("trackable_id", t.id);
      expect(bridges).toEqual([]);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("still breaks the streak on a gap when no tokens are available", async () => {
    const todayDow = new Date(todayUTC() + "T00:00:00Z").getUTCDay();
    const t = await makeTrackable({
      kind: "habit",
      difficulty: "easy",
      weekdays: [todayDow],
      createdAt: todayUTC(-20),
    });
    await setFreezeBalance(0);
    try {
      await seedHistoricalCompletion(t.id, todayUTC(-14), 10, 10, 1);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(1); // no token to bridge the -7 gap
      expect(data.freeze_tokens).toBe(0);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("undo revokes a token granted by the completion it reverses", async () => {
    const funding = await makeTrackable({ kind: "habit", difficulty: "easy" });
    const t = await makeTrackable({ kind: "habit", difficulty: "easy" });
    await setFreezeBalance(0);
    try {
      await seedHistoricalCompletion(funding.id, todayUTC(-100), 1359, 0, 0);
      const complete = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(complete.data.freeze_tokens).toBe(1);

      const undo = await testClient.rpc("fn_undo_completion", { p_id: t.id });
      expect(undo.error).toBeNull();
      expect(undo.data.freeze_tokens).toBe(0);
      expect(await getFreezeBalance()).toBe(0);
    } finally {
      await cleanupTrackable(t.id);
      await cleanupTrackable(funding.id);
    }
  });

  it("undo refunds a token spent by the completion it reverses", async () => {
    const todayDow = new Date(todayUTC() + "T00:00:00Z").getUTCDay();
    const t = await makeTrackable({
      kind: "habit",
      difficulty: "easy",
      weekdays: [todayDow],
      createdAt: todayUTC(-20),
    });
    await setFreezeBalance(1);
    try {
      await seedHistoricalCompletion(t.id, todayUTC(-14), 10, 10, 1);
      const complete = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(complete.data.freeze_tokens).toBe(0);

      const undo = await testClient.rpc("fn_undo_completion", { p_id: t.id });
      expect(undo.error).toBeNull();
      expect(undo.data.freeze_tokens).toBe(1);
      expect(await getFreezeBalance()).toBe(1);
    } finally {
      await cleanupTrackable(t.id);
    }
  });
});

describe("ownership / RLS", () => {
  it("hides another user's trackable — treated as not found", async () => {
    const otherEmail = `habiteer.rpctest.other.${Date.now()}@gmail.com`;
    const otherClient = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL!,
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!
    );
    const { error: signUpErr } = await otherClient.auth.signUp({ email: otherEmail, password: process.env.TEST_OTHER_PASSWORD ?? "" });
    expect(signUpErr).toBeNull();
    const { data: userData } = await otherClient.auth.getUser();
    const { data: otherTrackable, error: insertErr } = await otherClient
      .from("trackables")
      .insert({
        user_id: userData.user!.id,
        kind: "habit",
        name: "[TEST] other user's habit",
        emoji: "🔒",
        difficulty: "easy",
        coin_value: 10,
        period: "day",
        quota: 1,
      })
      .select()
      .single();
    expect(insertErr).toBeNull();

    try {
      const { error } = await testClient.rpc("fn_complete_trackable", { p_id: otherTrackable!.id });
      expect(error).not.toBeNull();
    } finally {
      await otherClient.from("trackables").delete().eq("id", otherTrackable!.id);
    }
  });
});

describe("fn_join_group", () => {
  let fundingId: string;
  beforeAll(async () => {
    const { trackableId } = await seedXp(400); // comfortably level 3+, required to create a group
    fundingId = trackableId;
  });
  afterAll(async () => {
    await cleanupTrackable(fundingId);
  });

  it("adds membership with a valid code", async () => {
    const group = await makeGroup("join-valid");
    const other = await makeOtherUser();
    try {
      const { data, error } = await other.client.rpc("fn_join_group", { p_code: group.invite_code });
      expect(error).toBeNull();
      expect(data.id).toBe(group.id);
      const { data: membership } = await testClient
        .from("group_members")
        .select("*")
        .eq("group_id", group.id)
        .eq("user_id", other.userId);
      expect(membership?.length).toBe(1);
    } finally {
      await cleanupGroup(group.id);
    }
  });

  it("rejects an invalid code", async () => {
    const { error } = await testClient.rpc("fn_join_group", { p_code: "NOPE99" });
    expect(error).not.toBeNull();
  });

  it("is idempotent when joining twice", async () => {
    const group = await makeGroup("join-twice");
    const other = await makeOtherUser();
    try {
      const first = await other.client.rpc("fn_join_group", { p_code: group.invite_code });
      expect(first.error).toBeNull();
      const second = await other.client.rpc("fn_join_group", { p_code: group.invite_code });
      expect(second.error).toBeNull();
      const { data: memberships } = await testClient
        .from("group_members")
        .select("*")
        .eq("group_id", group.id)
        .eq("user_id", other.userId);
      expect(memberships?.length).toBe(1); // no duplicate row
    } finally {
      await cleanupGroup(group.id);
    }
  });
});

describe("fn_contribute_to_reward", () => {
  let fundingId: string;
  beforeAll(async () => {
    const { trackableId } = await seedXp(400);
    fundingId = trackableId;
  });
  afterAll(async () => {
    await cleanupTrackable(fundingId);
  });

  it("rejects a contribution from a non-member", async () => {
    const group = await makeGroup("contrib-nonmember");
    const reward = await makeSharedReward(group.id, 100);
    const other = await makeOtherUser();
    try {
      const { error } = await other.client.rpc("fn_contribute_to_reward", { p_reward_id: reward.id, p_amount: 10 });
      expect(error).not.toBeNull();
    } finally {
      await cleanupSharedReward(reward.id);
      await cleanupGroup(group.id);
    }
  });

  it("deducts the contributor's balance and unlocks at target", async () => {
    const group = await makeGroup("contrib-unlock");
    const reward = await makeSharedReward(group.id, 20);
    const funding = await makeTrackable({ kind: "task", difficulty: "hard" }); // +26 coins
    try {
      await testClient.rpc("fn_complete_trackable", { p_id: funding.id });
      const before = await ledgerBalance();

      const { data, error } = await testClient.rpc("fn_contribute_to_reward", {
        p_reward_id: reward.id,
        p_amount: 20,
      });
      expect(error).toBeNull();
      expect(data.unlocked).toBe(true);
      expect(data.totalContributed).toBe(20);
      const after = await ledgerBalance();
      expect(after).toBe(before - 20);

      const { data: row } = await testClient.from("rewards").select("completed_at").eq("id", reward.id).single();
      expect(row?.completed_at).not.toBeNull();
    } finally {
      await cleanupSharedReward(reward.id);
      await cleanupTrackable(funding.id);
      await cleanupGroup(group.id);
    }
  });

  it("leaves it un-unlocked when below target", async () => {
    const group = await makeGroup("contrib-partial");
    const reward = await makeSharedReward(group.id, 1000);
    const funding = await makeTrackable({ kind: "task", difficulty: "hard" });
    try {
      await testClient.rpc("fn_complete_trackable", { p_id: funding.id });
      const { data, error } = await testClient.rpc("fn_contribute_to_reward", {
        p_reward_id: reward.id,
        p_amount: 10,
      });
      expect(error).toBeNull();
      expect(data.unlocked).toBe(false);
      const { data: row } = await testClient.from("rewards").select("completed_at").eq("id", reward.id).single();
      expect(row?.completed_at).toBeNull();
    } finally {
      await cleanupSharedReward(reward.id);
      await cleanupTrackable(funding.id);
      await cleanupGroup(group.id);
    }
  });

  it("rejects contributing more than the caller's balance, with no partial row", async () => {
    const group = await makeGroup("contrib-insufficient");
    const reward = await makeSharedReward(group.id, 999999);
    try {
      const { error } = await testClient.rpc("fn_contribute_to_reward", {
        p_reward_id: reward.id,
        p_amount: 999999,
      });
      expect(error).not.toBeNull();
      const { data: contributions } = await testClient
        .from("reward_contributions")
        .select("id")
        .eq("reward_id", reward.id);
      expect(contributions?.length).toBe(0);
    } finally {
      await cleanupSharedReward(reward.id);
      await cleanupGroup(group.id);
    }
  });
});

/** Days strictly before today within today's own Mon-Sun week — could be empty if today is Monday. */
function priorDaysInCurrentWeek(): string[] {
  const start = weekStart(todayUTC());
  const days: string[] = [];
  let d = todayUTC();
  for (;;) {
    d = prevDay(d);
    if (d < start) break;
    days.push(d);
  }
  return days;
}

function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

describe("fn_complete_trackable — period week/month recurrence", () => {
  let fundingId: string;
  beforeAll(async () => {
    const { trackableId } = await seedXp(2000); // comfortably level 5+, required to create period week/month
    fundingId = trackableId;
  });
  afterAll(async () => {
    await cleanupTrackable(fundingId);
  });

  it("reaches quota on the completion that crosses it this week, extending the streak", async () => {
    const priorDays = priorDaysInCurrentWeek().slice(0, 2);
    const quota = priorDays.length + 1;
    const t = await makeTrackable({ kind: "habit", period: "week", quota, difficulty: "easy" });
    try {
      for (const d of priorDays) await seedHistoricalCompletion(t.id, d, 0, 0, 0);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(1);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("a completion beyond quota in the same week doesn't inflate the streak", async () => {
    const priorDays = priorDaysInCurrentWeek();
    if (priorDays.length === 0) return; // Monday: nothing to pre-satisfy quota with before today
    const quota = priorDays.length; // already met by seeded history alone, before today's completion
    const t = await makeTrackable({ kind: "habit", period: "week", quota, difficulty: "easy" });
    try {
      for (const d of priorDays) await seedHistoricalCompletion(t.id, d, 0, 0, 0);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(1); // not 2 — the extra completion doesn't add another period
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("a satisfied prior week extends the streak even though the current week hasn't met quota yet", async () => {
    const lastWeekStart = prevPeriodStart(weekStart(todayUTC()), "week");
    const t = await makeTrackable({
      kind: "habit",
      period: "week",
      quota: 2,
      difficulty: "easy",
      createdAt: prevPeriodStart(lastWeekStart, "week"),
    });
    try {
      await seedHistoricalCompletion(t.id, lastWeekStart, 0, 0, 0);
      await seedHistoricalCompletion(t.id, addDays(lastWeekStart, 1), 0, 0, 0);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      // This week has only today's completion (< quota 2), so it doesn't count yet —
      // but last week's satisfied pair still extends the streak to 1.
      expect(data.streak_after).toBe(1);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("a fully elapsed under-quota week breaks the streak, regardless of older history", async () => {
    const lastWeekStart = prevPeriodStart(weekStart(todayUTC()), "week");
    const twoWeeksAgoStart = prevPeriodStart(lastWeekStart, "week");
    const t = await makeTrackable({
      kind: "habit",
      period: "week",
      quota: 3,
      difficulty: "easy",
      createdAt: prevPeriodStart(twoWeeksAgoStart, "week"),
    });
    try {
      await seedHistoricalCompletion(t.id, lastWeekStart, 0, 0, 0); // only 1 completion last week, under quota 3
      // 3 completions two weeks ago — would satisfy quota if reachable, proving it isn't once a nearer week breaks.
      await seedHistoricalCompletion(t.id, twoWeeksAgoStart, 0, 0, 0);
      await seedHistoricalCompletion(t.id, addDays(twoWeeksAgoStart, 1), 0, 0, 0);
      await seedHistoricalCompletion(t.id, addDays(twoWeeksAgoStart, 2), 0, 0, 0);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(0);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("bridges one under-quota prior week with a freeze token, when a met week lies behind it", async () => {
    const lastWeekStart = prevPeriodStart(weekStart(todayUTC()), "week");
    const twoWeeksAgoStart = prevPeriodStart(lastWeekStart, "week");
    const t = await makeTrackable({
      kind: "habit",
      period: "week",
      quota: 3,
      difficulty: "easy",
      createdAt: prevPeriodStart(twoWeeksAgoStart, "week"),
    });
    await setFreezeBalance(1);
    try {
      await seedHistoricalCompletion(t.id, lastWeekStart, 0, 0, 0); // 1 completion last week, under quota 3
      await seedHistoricalCompletion(t.id, twoWeeksAgoStart, 0, 0, 0); // two weeks ago: quota met
      await seedHistoricalCompletion(t.id, addDays(twoWeeksAgoStart, 1), 0, 0, 0);
      await seedHistoricalCompletion(t.id, addDays(twoWeeksAgoStart, 2), 0, 0, 0);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(2); // last week bridged + two weeks ago met
      expect(await getFreezeBalance()).toBe(0);
      const { data: bridges } = await testClient.from("freeze_bridges").select("bridged_on").eq("trackable_id", t.id);
      expect(bridges).toEqual([{ bridged_on: lastWeekStart }]);
    } finally {
      await cleanupTrackable(t.id);
      await setFreezeBalance(0);
    }
  });

  it("spends no token on an under-quota week with no met week behind it (review batch 3)", async () => {
    const lastWeekStart = prevPeriodStart(weekStart(todayUTC()), "week");
    const t = await makeTrackable({
      kind: "habit",
      period: "week",
      quota: 3,
      difficulty: "easy",
      createdAt: prevPeriodStart(lastWeekStart, "week"),
    });
    await setFreezeBalance(1);
    try {
      await seedHistoricalCompletion(t.id, lastWeekStart, 0, 0, 0); // 1 completion last week; nothing met before it
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(0);
      expect(await getFreezeBalance()).toBe(1); // kept: no streak ran past the gap
    } finally {
      await cleanupTrackable(t.id);
      await setFreezeBalance(0);
    }
  });

  it("supports monthly quota habits, including cross-month streak accumulation", async () => {
    const lastMonthStart = prevPeriodStart(monthStart(todayUTC()), "month");
    const t = await makeTrackable({
      kind: "habit",
      period: "month",
      quota: 1,
      difficulty: "easy",
      createdAt: prevPeriodStart(lastMonthStart, "month"),
    });
    try {
      await seedHistoricalCompletion(t.id, lastMonthStart, 0, 0, 0);
      const { data, error } = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(error).toBeNull();
      expect(data.streak_after).toBe(2); // last month (satisfied) + this month (satisfied by today's own completion)
    } finally {
      await cleanupTrackable(t.id);
    }
  });
});

describe("cosmetics — profile equip gate", () => {
  afterEach(async () => {
    // Never leave the persistent account with a cosmetic above its level, or
    // subsequent profile updates (incl. other tests) fail the WITH CHECK.
    await resetCosmetics();
  });

  it("equips a cosmetic unlocked at or below the caller's level", async () => {
    const seeded = await seedXp(9000); // comfortably past level 10
    try {
      const { error } = await updateProfile({ avatar_color: "yellow" }); // unlocks at level 10
      expect(error).toBeNull();
      expect((await getProfileCosmetics()).avatar_color).toBe("yellow");
    } finally {
      await resetCosmetics();
      await seeded.cleanup();
    }
  });

  it("rejects a cosmetic that needs a higher level than the caller has", async () => {
    // The persistent test account is nowhere near level 20 without seeding.
    const { error } = await updateProfile({ avatar_color: "ink" }); // unlocks at level 20
    expect(error).not.toBeNull();
  });

  it("rejects an unknown cosmetic id", async () => {
    const { error } = await updateProfile({ title_id: "definitely-not-real" });
    expect(error).not.toBeNull();
  });

  it("still allows a display-name-only update with cosmetics untouched", async () => {
    const { error } = await updateProfile({ display_name: "[TEST] cosmetics name" });
    expect(error).toBeNull();
  });

  it("equips a card skin unlocked at or below the caller's level", async () => {
    const seeded = await seedXp(9000); // past level 10
    try {
      const { error } = await updateProfile({ card_skin: "lavender" }); // unlocks at level 8
      expect(error).toBeNull();
      expect((await getProfileCosmetics()).card_skin).toBe("lavender");
    } finally {
      await resetCosmetics();
      await seeded.cleanup();
    }
  });

  it("rejects a card skin that needs a higher level than the caller has", async () => {
    const { error } = await updateProfile({ card_skin: "peach" }); // unlocks at level 15
    expect(error).not.toBeNull();
  });

  it("rejects an unknown card skin id", async () => {
    const { error } = await updateProfile({ card_skin: "not-a-real-skin" });
    expect(error).not.toBeNull();
  });
});

describe("trackables — level 5 gate for week/month recurrence", () => {
  it("rejects creating a period='week' trackable below level 5", async () => {
    const { data: userData } = await testClient.auth.getUser();
    const { error } = await testClient.from("trackables").insert({
      user_id: userData.user!.id,
      kind: "habit",
      name: "[TEST] gate-check",
      emoji: "🧪",
      difficulty: "easy",
      coin_value: 10,
      period: "week",
      quota: 3,
    });
    expect(error).not.toBeNull();
  });
});

describe("fn_claim_quest", () => {
  afterEach(async () => {
    await cleanupQuests();
  });

  it("rejects an unknown quest id", async () => {
    const { error } = await testClient.rpc("fn_claim_quest", { p_quest_id: "definitely-not-a-quest" });
    expect(error).not.toBeNull();
  });

  it("credits the coin reward once for a met quest, then rejects a second claim that week", async () => {
    // coin_rush needs >=200 coins earned this week; one seeded completion meets it.
    // (coins_earned is summed from completions, NOT the ledger, so seeding doesn't move the balance.)
    const t = await makeTrackable({ kind: "habit", name: "quest-fuel" });
    try {
      await seedHistoricalCompletion(t.id, todayUTC(0), 0, 200, 0);
      const before = await ledgerBalance();

      // The reward comes from constants.ts, which the SQL mirrors (it was 50 until 16 Dec 2026).
      const reward = QUESTS.find((q) => q.id === "coin_rush")!.reward;
      const { data, error } = await testClient.rpc("fn_claim_quest", { p_quest_id: "coin_rush" });
      expect(error).toBeNull();
      expect(data.reward).toBe(reward);
      expect(await ledgerBalance()).toBe(before + reward);

      const second = await testClient.rpc("fn_claim_quest", { p_quest_id: "coin_rush" });
      expect(second.error).not.toBeNull(); // once-per-week
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("rejects claiming a quest whose goal isn't met", async () => {
    // busy_bee needs 15 completions this week; a fresh trackable + nothing seeded won't reach it.
    // (The shared account may carry a few completions this week, but not 15 after cleanups.)
    const { error } = await testClient.rpc("fn_claim_quest", { p_quest_id: "busy_bee" });
    expect(error).not.toBeNull();
  });
});

// Phase S — the economy's privilege boundary. These are the highest-value
// tests in this file: they assert that the tables carrying money, XP and
// capability gates are NOT writable by an ordinary authenticated client, so
// every mutation has to go through an RPC that enforces the game's rules.
//
// Before Phase S all four of these FAILED — a signed-in user could mint
// 999,999 coins, forge a completion with arbitrary xp_earned, and set their
// own freeze balance, via a single PostgREST call. Verified live, not
// theorised. If any of these ever passes an insert again, the whole economy
// is advisory and every level gate (groups L3, recurrence L5, cosmetics) is
// forgeable, since they all derive from sum(xp_earned).
describe("economy integrity — client write paths must be closed", () => {
  it("rejects a direct coin_ledger insert (no minting coins)", async () => {
    const { data: user } = await testClient.auth.getUser();
    const before = await ledgerBalance();
    // `select()` so a row that DOES slip through comes back with its id and can
    // be swept in the finally. Learned the hard way: the first (red) run of
    // this test, before the policy was fixed, inserted successfully, failed its
    // assertion, and left 999,999 coins sitting in the shared test account. A
    // security test has to clean up the thing it's proving is impossible.
    const { data: leaked, error } = await testClient
      .from("coin_ledger")
      .insert({ user_id: user.user!.id, delta: 999999, kind: "earn" })
      .select()
      .maybeSingle();
    try {
      expect(error).not.toBeNull();
      expect(await ledgerBalance()).toBe(before);
    } finally {
      if (leaked?.id) await sweepLedgerRow(leaked.id);
    }
  });

  it("rejects a direct completions insert (no forging XP, streaks or level gates)", async () => {
    const t = await makeTrackable({ kind: "habit" });
    try {
      const { data: user } = await testClient.auth.getUser();
      const { error } = await testClient.from("completions").insert({
        trackable_id: t.id,
        user_id: user.user!.id,
        completed_on: "2019-01-01",
        xp_earned: 999999,
        coins_earned: 0,
        streak_after: 999,
      });
      expect(error).not.toBeNull();
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("rejects a direct freeze_tokens write (no self-granting streak protection)", async () => {
    // Asserted by EFFECT, not by error: with no permissive UPDATE policy,
    // PostgREST reports success but the statement matches zero rows (only
    // INSERT raises an RLS violation). "Balance unchanged" is the real
    // security property, and checking it this way would also catch a future
    // policy that let the write through silently.
    const { data: user } = await testClient.auth.getUser();
    await setFreezeBalance(2);
    const { error } = await testClient
      .from("freeze_tokens")
      .update({ balance: 99 })
      .eq("user_id", user.user!.id);
    expect(error).toBeNull(); // no error…
    expect(await getFreezeBalance()).toBe(2); // …but no write either
  });

  it("rejects a direct freeze_tokens insert for a user with no row yet", async () => {
    // The INSERT path does raise, so assert the error here.
    const { data: user } = await testClient.auth.getUser();
    const { error } = await testClient
      .from("freeze_tokens")
      .insert({ user_id: user.user!.id, balance: 99 });
    expect(error).not.toBeNull();
  });

  it("rejects a direct quest_claims insert (no claiming a reward without earning it)", async () => {
    const { data: user } = await testClient.auth.getUser();
    const { error } = await testClient.from("quest_claims").insert({
      user_id: user.user!.id,
      quest_id: "busy_bee",
      week: weekStart(todayUTC()),
      reward: 40,
    });
    expect(error).not.toBeNull();
  });

  it("rejects a direct reward_contributions insert (no free contributions)", async () => {
    const xp = await seedXp(400); // groups need level 3
    const group = await makeGroup("contrib-direct");
    const reward = await makeSharedReward(group.id, 100);
    try {
      const { data: user } = await testClient.auth.getUser();
      const { error } = await testClient
        .from("reward_contributions")
        .insert({ reward_id: reward.id, user_id: user.user!.id, amount: 99 });
      expect(error).not.toBeNull();
    } finally {
      await cleanupSharedReward(reward.id);
      await cleanupGroup(group.id);
      await cleanupTrackable(xp.trackableId);
    }
  });

  it("still completes and undoes normally through the RPCs", async () => {
    // The boundary must not break the real path: these go through
    // fn_complete_trackable / fn_undo_completion, which are security definer
    // and therefore no longer depend on the caller's own insert rights.
    const t = await makeTrackable({ kind: "habit", coinValue: 10 });
    try {
      const before = await ledgerBalance();
      const done = await testClient.rpc("fn_complete_trackable", { p_id: t.id });
      expect(done.error).toBeNull();
      expect(await ledgerBalance()).toBe(before + 10);

      const undone = await testClient.rpc("fn_undo_completion", { p_id: t.id });
      expect(undone.error).toBeNull();
      expect(await ledgerBalance()).toBe(before);
    } finally {
      await cleanupTrackable(t.id);
    }
  });
});

// Phase P — staked pledges. The economy-critical block: every test here is
// either "the user gets exactly what they earned" or "the user cannot extract
// what they didn't". Real coins move, so these assert on balance deltas, not
// just on absence of error.
describe("pledges — fn_create_pledge", () => {
  afterEach(async () => {
    await cleanupPledges();
  });

  it("debits the stake and creates an active pledge", async () => {
    const t = await makeTrackable({ kind: "habit" });
    const unfund = await fundCoins(60);
    try {
      const before = await ledgerBalance();
      const { data, error } = await testClient.rpc("fn_create_pledge", {
        p_trackable_id: t.id, p_target_count: 20,
        p_starts_on: todayUTC(), p_ends_on: todayUTC(27), p_staked_coins: 50,
      });
      expect(error).toBeNull();
      expect(data.staked).toBe(50);
      expect(await ledgerBalance()).toBe(before - 50);
      expect((await getPledge(data.id)).state).toBe("active");
    } finally {
      await unfund();
      await cleanupTrackable(t.id);
    }
  });

  it("rejects a stake above the balance, with no partial debit", async () => {
    const t = await makeTrackable({ kind: "habit" });
    try {
      const before = await ledgerBalance();
      expect(before).toBeLessThan(GOAL_STAKE_MAX); // precondition: the cap must not be what rejects it
      const { error } = await testClient.rpc("fn_create_pledge", {
        p_trackable_id: t.id, p_target_count: 20,
        p_starts_on: todayUTC(), p_ends_on: todayUTC(27), p_staked_coins: GOAL_STAKE_MAX,
      });
      expect(error?.message).toMatch(/insufficient coins/);
      expect(await ledgerBalance()).toBe(before); // rolled back whole
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("rejects a target below the minimum — the coin-printer guard", async () => {
    const t = await makeTrackable({ kind: "habit" });
    const unfund = await fundCoins(60);
    try {
      const { error } = await testClient.rpc("fn_create_pledge", {
        p_trackable_id: t.id, p_target_count: 1,
        p_starts_on: todayUTC(), p_ends_on: todayUTC(27), p_staked_coins: 50,
      });
      expect(error).not.toBeNull();
    } finally {
      await unfund();
      await cleanupTrackable(t.id);
    }
  });

  it("rejects pledging on a task (its target could never be reached)", async () => {
    const t = await makeTrackable({ kind: "task" });
    const unfund = await fundCoins(60);
    try {
      const { error } = await testClient.rpc("fn_create_pledge", {
        p_trackable_id: t.id, p_target_count: 20,
        p_starts_on: todayUTC(), p_ends_on: todayUTC(27), p_staked_coins: 50,
      });
      expect(error).not.toBeNull();
    } finally {
      await unfund();
      await cleanupTrackable(t.id);
    }
  });

  it("rejects a backdated start, which would pay for completions made before the stake", async () => {
    const t = await makeTrackable({ kind: "habit" });
    const unfund = await fundCoins(60);
    try {
      const before = await ledgerBalance();
      const { error } = await testClient.rpc("fn_create_pledge", {
        p_trackable_id: t.id, p_target_count: 20,
        p_starts_on: todayUTC(-3), p_ends_on: todayUTC(27), p_staked_coins: 50,
      });
      expect(error?.message).toMatch(/a pledge starts today/);
      expect(await ledgerBalance()).toBe(before);
    } finally {
      await unfund();
      await cleanupTrackable(t.id);
    }
  });

  it("rejects a stake above the cap, even when the balance covers it", async () => {
    const t = await makeTrackable({ kind: "habit" });
    const unfund = await fundCoins(GOAL_STAKE_MAX + 10);
    try {
      const { error } = await testClient.rpc("fn_create_pledge", {
        p_trackable_id: t.id, p_target_count: 20,
        p_starts_on: todayUTC(), p_ends_on: todayUTC(27), p_staked_coins: GOAL_STAKE_MAX + 10,
      });
      expect(error?.message).toMatch(/stake above maximum/);
    } finally {
      await unfund();
      await cleanupTrackable(t.id);
    }
  });

  it("rejects a second overlapping ACTIVE pledge on the same habit", async () => {
    const t = await makeTrackable({ kind: "habit" });
    const unfund = await fundCoins(120);
    try {
      const first = await testClient.rpc("fn_create_pledge", {
        p_trackable_id: t.id, p_target_count: 20,
        p_starts_on: todayUTC(), p_ends_on: todayUTC(27), p_staked_coins: 50,
      });
      expect(first.error).toBeNull();
      const balAfterFirst = await ledgerBalance();

      const second = await testClient.rpc("fn_create_pledge", {
        p_trackable_id: t.id, p_target_count: 20,
        p_starts_on: todayUTC(), p_ends_on: todayUTC(40), p_staked_coins: 50,
      });
      expect(second.error).not.toBeNull();
      // The rejected attempt must not have kept its debit.
      expect(await ledgerBalance()).toBe(balAfterFirst);
    } finally {
      await unfund();
      await cleanupTrackable(t.id);
    }
  });
});

describe("pledges — banking, settlement and idempotency", () => {
  afterEach(async () => {
    await cleanupPledges();
  });

  it("banks one checkpoint's share and is idempotent on a second tap", async () => {
    const t = await makeTrackable({ kind: "habit", createdAt: todayUTC(-30) });
    try {
      // target 8 -> thresholds 2,4,6,8. Seed 2 completions = checkpoint 1 only.
      const id = await seedPledge({
        trackableId: t.id as string, targetCount: 8,
        startsOn: todayUTC(-10), endsOn: todayUTC(17), stakedCoins: 40,
      });
      await seedHistoricalCompletion(t.id as string, todayUTC(-2), 10, 0, 1);
      await seedHistoricalCompletion(t.id as string, todayUTC(-1), 10, 0, 2);

      const before = await ledgerBalance();
      const first = await testClient.rpc("fn_bank_goal_checkpoint", { p_id: id });
      expect(first.error).toBeNull();
      expect(first.data.banked).toBe(1);
      expect(first.data.payout).toBe(10); // floor(40/4)
      expect(await ledgerBalance()).toBe(before + 10);

      // Same progress, nothing new earned -> must refuse, not pay again.
      const second = await testClient.rpc("fn_bank_goal_checkpoint", { p_id: id });
      expect(second.error).not.toBeNull();
      expect(await ledgerBalance()).toBe(before + 10);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("pays exactly once when two banks race — the double-pay guard", async () => {
    const t = await makeTrackable({ kind: "habit", createdAt: todayUTC(-30) });
    try {
      const id = await seedPledge({
        trackableId: t.id as string, targetCount: 8,
        startsOn: todayUTC(-10), endsOn: todayUTC(17), stakedCoins: 40,
      });
      await seedHistoricalCompletion(t.id as string, todayUTC(-2), 10, 0, 1);
      await seedHistoricalCompletion(t.id as string, todayUTC(-1), 10, 0, 2);

      const before = await ledgerBalance();
      // Fire simultaneously: without the `for update` lock both would read
      // checkpoints_banked = 0 and both insert a pledge_return.
      const [a, b] = await Promise.all([
        testClient.rpc("fn_bank_goal_checkpoint", { p_id: id }),
        testClient.rpc("fn_bank_goal_checkpoint", { p_id: id }),
      ]);
      const succeeded = [a, b].filter((r) => !r.error).length;
      expect(succeeded).toBe(1); // exactly one wins
      expect(await ledgerBalance()).toBe(before + 10); // paid once, not twice
      expect((await getPledge(id)).checkpoints_banked).toBe(1);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("returns the whole stake plus bonus and grants the title on completion", async () => {
    const t = await makeTrackable({ kind: "habit", createdAt: todayUTC(-30) });
    try {
      const id = await seedPledge({
        trackableId: t.id as string, targetCount: 8,
        startsOn: todayUTC(-10), endsOn: todayUTC(17), stakedCoins: 40,
      });
      for (let i = 8; i >= 1; i--) {
        await seedHistoricalCompletion(t.id as string, todayUTC(-i), 10, 0, 9 - i);
      }
      expect(await hasTitleGrant("marathoner")).toBe(false);

      const before = await ledgerBalance();
      const { data, error } = await testClient.rpc("fn_bank_goal_checkpoint", { p_id: id });
      expect(error).toBeNull();
      expect(data.kept).toBe(true);
      expect(data.payout).toBe(40); // full stake, banked in one go
      expect(data.bonus).toBe(20); // 50% of 40
      expect(await ledgerBalance()).toBe(before + 60);
      expect((await getPledge(id)).state).toBe("kept");
      expect(await hasTitleGrant("marathoner")).toBe(true);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("settling an elapsed window banks what was EARNED before forfeiting the rest", async () => {
    // The fairness case: 4/8 done (checkpoint 2 reached) but never banked, and
    // the window has closed. They must still get those two checkpoints.
    const t = await makeTrackable({ kind: "habit", createdAt: todayUTC(-40) });
    try {
      const id = await seedPledge({
        trackableId: t.id as string, targetCount: 8,
        startsOn: todayUTC(-30), endsOn: todayUTC(-2), stakedCoins: 40,
      });
      for (let i = 20; i >= 17; i--) {
        await seedHistoricalCompletion(t.id as string, todayUTC(-i), 10, 0, 21 - i);
      }

      const before = await ledgerBalance();
      const { data, error } = await testClient.rpc("fn_settle_goal", { p_id: id });
      expect(error).toBeNull();
      expect(data.state).toBe("forfeited");
      expect(data.payout).toBe(20); // 2 of 4 checkpoints = 2 * floor(40/4)
      expect(data.forfeited).toBe(20); // only the unearned half is lost
      expect(await ledgerBalance()).toBe(before + 20);
      expect(await hasTitleGrant("marathoner")).toBe(false);
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("refuses to settle a window that hasn't ended, and is idempotent once settled", async () => {
    const t = await makeTrackable({ kind: "habit", createdAt: todayUTC(-30) });
    try {
      const live = await seedPledge({
        trackableId: t.id as string, targetCount: 8,
        startsOn: todayUTC(-5), endsOn: todayUTC(20), stakedCoins: 40,
      });
      const tooEarly = await testClient.rpc("fn_settle_goal", { p_id: live });
      expect(tooEarly.error).not.toBeNull();

      const done = await seedPledge({
        trackableId: t.id as string, targetCount: 8,
        startsOn: todayUTC(-40), endsOn: todayUTC(-30), stakedCoins: 40,
      });
      const first = await testClient.rpc("fn_settle_goal", { p_id: done });
      expect(first.error).toBeNull();
      const bal = await ledgerBalance();
      const again = await testClient.rpc("fn_settle_goal", { p_id: done });
      expect(again.error).toBeNull();
      expect(again.data.alreadySettled).toBe(true);
      expect(await ledgerBalance()).toBe(bal); // no second payout
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("abandoning banks the earned part and forfeits the remainder", async () => {
    const t = await makeTrackable({ kind: "habit", createdAt: todayUTC(-30) });
    try {
      const id = await seedPledge({
        trackableId: t.id as string, targetCount: 8,
        startsOn: todayUTC(-10), endsOn: todayUTC(17), stakedCoins: 40,
      });
      await seedHistoricalCompletion(t.id as string, todayUTC(-2), 10, 0, 1);
      await seedHistoricalCompletion(t.id as string, todayUTC(-1), 10, 0, 2);

      const before = await ledgerBalance();
      const { data, error } = await testClient.rpc("fn_abandon_pledge", { p_id: id });
      expect(error).toBeNull();
      expect(data.payout).toBe(10); // checkpoint 1 was genuinely earned
      expect(data.forfeited).toBe(30);
      expect(await ledgerBalance()).toBe(before + 10);
      expect((await getPledge(id)).state).toBe("forfeited");

      // A settled pledge can't be banked afterwards.
      const late = await testClient.rpc("fn_bank_goal_checkpoint", { p_id: id });
      expect(late.error).not.toBeNull();
    } finally {
      await cleanupTrackable(t.id);
    }
  });

  it("refuses to act on another user's pledge", async () => {
    // security definer means RLS no longer filters — the explicit
    // `user_id = auth.uid()` in each RPC is the only thing stopping this.
    const other = await makeOtherUser();
    try {
      const { data: t } = await other.client
        .from("trackables")
        .insert({
          user_id: other.userId, kind: "habit", name: "[TEST] theirs",
          emoji: "🧪", difficulty: "easy", coin_value: 10, period: "day", quota: 1,
        })
        .select()
        .single();

      const theirGoal = await (async () => {
        const { Client } = await import("pg");
        const c = new Client({ connectionString: process.env.DATABASE_URL! });
        await c.connect();
        const { rows } = await c.query(
          `insert into goals (user_id, trackable_id, target_count, starts_on, ends_on, staked_coins)
           values ($1,$2,8,$3,$4,40) returning id`,
          [other.userId, t.id, todayUTC(-10), todayUTC(17)]
        );
        await c.end();
        return rows[0].id as string;
      })();

      for (const fn of ["fn_bank_goal_checkpoint", "fn_settle_goal", "fn_abandon_pledge"]) {
        const { error } = await testClient.rpc(fn, { p_id: theirGoal });
        expect(error, `${fn} must reject another user's pledge`).not.toBeNull();
      }

      const { Client } = await import("pg");
      const c = new Client({ connectionString: process.env.DATABASE_URL! });
      await c.connect();
      await c.query(`delete from goals where id = $1`, [theirGoal]);
      await c.query(`delete from trackables where id = $1`, [t.id]);
      await c.end();
    } finally {
      // buddy accounts are reused; nothing else to tear down
    }
  });
});

describe("pledges — a staked habit can't be archived out from under the pledge", () => {
  afterEach(async () => {
    await cleanupPledges();
  });

  it("refuses to archive a habit that has an active pledge", async () => {
    // fn_complete_trackable raises on an archived habit, so archiving mid-pledge
    // would strand the stake: no further progress possible, no checkpoint
    // reachable, coins gone. Blocked at the policy, not just in the UI.
    const t = await makeTrackable({ kind: "habit" });
    try {
      await seedPledge({
        trackableId: t.id as string, targetCount: 8,
        startsOn: todayUTC(), endsOn: todayUTC(27), stakedCoins: 40,
      });
      const { error } = await testClient
        .from("trackables")
        .update({ archived_at: new Date().toISOString() })
        .eq("id", t.id);
      expect(error).not.toBeNull(); // WITH CHECK violation raises, unlike a missing policy
    } finally {
      await cleanupPledges();
      await cleanupTrackable(t.id);
    }
  });

  it("still archives a habit whose pledge has been settled", async () => {
    const t = await makeTrackable({ kind: "habit" });
    try {
      await seedPledge({
        trackableId: t.id as string, targetCount: 8,
        startsOn: todayUTC(-40), endsOn: todayUTC(-10), stakedCoins: 40,
        state: "forfeited",
      });
      const { error } = await testClient
        .from("trackables")
        .update({ archived_at: new Date().toISOString() })
        .eq("id", t.id);
      expect(error).toBeNull();
    } finally {
      await cleanupPledges();
      await cleanupTrackable(t.id);
    }
  });

  it("still archives a habit that was never pledged on", async () => {
    const t = await makeTrackable({ kind: "habit" });
    try {
      const { error } = await testClient
        .from("trackables")
        .update({ archived_at: new Date().toISOString() })
        .eq("id", t.id);
      expect(error).toBeNull();
    } finally {
      await cleanupTrackable(t.id);
    }
  });
});
