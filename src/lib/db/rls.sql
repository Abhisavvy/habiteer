-- Enable RLS and restrict all user data to its owner.
alter table trackables  enable row level security;
alter table completions enable row level security;
alter table coin_ledger enable row level security;
alter table rewards     enable row level security;
alter table profiles      enable row level security;
alter table freeze_tokens enable row level security;

drop policy if exists "own trackables"    on trackables;
drop policy if exists "own completions"   on completions;
drop policy if exists "own ledger"        on coin_ledger;
drop policy if exists "own rewards"       on rewards;
drop policy if exists "own profile"       on profiles;
drop policy if exists "own freeze tokens" on freeze_tokens;

create policy "own trackables"    on trackables    for all using (user_id = auth.uid());
create policy "own rewards"       on rewards       for all using (user_id = auth.uid());
create policy "own profile"       on profiles      for all using (id = auth.uid());

-- Phase S — the economy's privilege boundary. `completions`, `coin_ledger`
-- and `freeze_tokens` are SELECT-ONLY for clients. They carry money, XP and
-- every capability gate, so only the security-definer RPCs may write them.
--
-- These were previously `for all using (user_id = auth.uid())` with NO
-- `WITH CHECK`. Postgres uses the USING expression as the insert/update check
-- when WITH CHECK is omitted on a FOR ALL policy, so that allowed a client to
-- INSERT any row it liked as long as user_id was its own. Verified live before
-- the fix: an ordinary signed-in user minted 999,999 coins with one
-- PostgREST call, forged a completion with xp_earned = 999999 (which forges
-- level, streaks, leaderboard rank, league tier, quest progress, and the L3
-- group / L5 recurrence / cosmetics gates — all derive from sum(xp_earned)),
-- and set their own freeze balance. `fn_redeem_reward`'s insufficient-funds
-- guard was decorative while the ledger itself was writable.
--
-- No INSERT/UPDATE/DELETE policy exists for these tables by design: with RLS
-- enabled and no permissive policy for a command, that command is denied.
-- This is why fn_complete_trackable/fn_undo_completion/fn_redeem_reward/
-- fn_contribute_to_reward had to become `security definer` first — they write
-- these tables and previously did so as the caller.
create policy "own completions"   on completions   for select using (user_id = auth.uid());
create policy "own ledger"        on coin_ledger   for select using (user_id = auth.uid());
create policy "own freeze tokens" on freeze_tokens for select using (user_id = auth.uid());

-- A new auth.users row must get a matching profiles row, or every insert into
-- trackables/rewards/etc for that user fails their FK constraint. Without this,
-- signing up leaves a user unable to create anything (found while testing the
-- Phase 2 RPCs — every trackable insert failed FK on "profiles").
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name, avatar)
  values (new.id, split_part(new.email, '@', 1), '')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- One-time backfill for any auth users created before this trigger existed.
insert into public.profiles (id, display_name, avatar)
select id, split_part(email, '@', 1), ''
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

-- The League view (weekly_leaderboard) is gone (review batch 1, 16 Dec 2026).
-- It ran as its owner, so it returned every account's id, display name and
-- weekly XP to anyone holding the public app key. League is off; if it comes
-- back it needs a function that scopes the board to the caller's groups.
drop view if exists weekly_leaderboard;

-- v2 Phase 2: groups + shared rewards + contributions (PLAN.md §5, §9).

alter table groups enable row level security;
alter table group_members enable row level security;
alter table reward_contributions enable row level security;

-- Shared by the "level 3+ to create a group / shared reward" gate (PLAN.md
-- §9) so that literal threshold isn't hand-copied into two policies.
create or replace function public.caller_level()
returns int
language sql
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select level from level_info(
    (select coalesce(sum(xp_earned), 0)::int from completions where user_id = auth.uid())
  );
$$;

-- A group_members policy can't subquery group_members itself in its own
-- USING clause — Postgres re-evaluates that policy for the subquery and
-- recurses forever ("infinite recursion detected in policy"). Routing the
-- lookup through a SECURITY DEFINER function breaks the cycle: it runs as
-- the function owner, which (absent FORCE ROW LEVEL SECURITY, unset here)
-- bypasses RLS for its own internal query instead of re-entering this policy.
create or replace function public.my_group_ids()
returns setof uuid
language sql
security definer
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select group_id from group_members where user_id = auth.uid();
$$;

drop policy if exists "member groups"          on groups;
drop policy if exists "create groups at level 3" on groups;
drop policy if exists "member group_members"   on group_members;
drop policy if exists "own rewards"             on rewards;
drop policy if exists "own or group rewards"    on rewards;
drop policy if exists "group reward_contributions select" on reward_contributions;
drop policy if exists "own contribution insert" on reward_contributions;

-- `or created_by = auth.uid()` matters at the exact moment of creation:
-- INSERT ... RETURNING (supabase-js's .insert().select()) checks this SELECT
-- policy against the new row within the SAME statement that fires the
-- on_group_created trigger below — too early to see the trigger's own
-- group_members insert. Without this clause a creator can't see the group
-- they just made. Membership (via the trigger) still governs everything
-- else scoped by my_group_ids() — rewards, contributions, re-fetching later.
create policy "member groups" on groups for select
  using (id in (select public.my_group_ids()) or created_by = auth.uid());

-- Joining a group by invite code goes through fn_join_group (SECURITY
-- DEFINER) instead — a non-member can't SELECT the group to find it
-- otherwise. No UPDATE/DELETE policy either; out of scope for this pass.
create policy "create groups at level 3" on groups for insert
  with check (created_by = auth.uid() and caller_level() >= 3);

-- INSERT ... RETURNING (what supabase-js's .insert().select() sends) also
-- requires the row to satisfy the SELECT policy, not just WITH CHECK — and
-- "member groups" only matches existing group_members rows. Without this,
-- a group's own creator can't see the group they just created. A second,
-- equally narrow SECURITY DEFINER exception (same justification as
-- fn_join_group): group_members has no INSERT policy for `authenticated` at
-- all, so a plain trigger would itself be blocked by RLS.
create or replace function public.handle_new_group()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  insert into group_members (group_id, user_id) values (new.id, new.created_by)
    on conflict (group_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_group_created on groups;
create trigger on_group_created
  after insert on groups
  for each row execute function public.handle_new_group();

create policy "member group_members" on group_members for select
  using (group_id in (select public.my_group_ids()));

-- Deliberately no INSERT policy on group_members for `authenticated` — the
-- only path in is fn_join_group, which bypasses RLS as SECURITY DEFINER.

-- Replaces the Phase 1 "own rewards" policy: personal rewards work exactly
-- as before, and shared rewards (user_id is null, group_id set) are visible
-- to / editable by any member of that group, matching PLAN.md §8's "members
-- contribute -> pool fills" model (no creator-only distinction).
create policy "own or group rewards" on rewards for all
  using (
    user_id = auth.uid()
    or group_id in (select public.my_group_ids())
  )
  with check (
    (user_id = auth.uid() and kind = 'personal')
    or (
      kind = 'shared' and user_id is null
      and group_id in (select public.my_group_ids())
      and caller_level() >= 3
    )
  );

create policy "group reward_contributions select" on reward_contributions for select
  using (
    reward_id in (
      select id from rewards where group_id in (select public.my_group_ids())
    )
  );

-- No INSERT policy on reward_contributions (review batch 1): the old one let a
-- member insert a contribution of any size without paying for it. The only
-- way in is fn_contribute_to_reward, which debits the ledger first.

-- v2 Phase 3: week/month quota recurrence (PLAN.md §7, §9).

drop policy if exists "own trackables" on trackables;

-- Replaces the Phase 1 "own trackables" policy (which had no WITH CHECK at
-- all). A plain edit to an existing day/weekday habit is untouched — period
-- stays 'day' — so only creating or converting a habit *into* week/month
-- recurrence needs level 5, per PLAN.md §9's "Lv 5 ... advanced recurrence".
-- Phase P adds the second clause: a habit carrying an ACTIVE pledge cannot be
-- archived. fn_complete_trackable raises on an archived habit, so archiving
-- mid-pledge would strand the stake — no further progress possible, no
-- checkpoint reachable, coins simply gone. The player has to settle or give up
-- (which pays back everything earned) before the habit can leave the list.
-- Enforced here rather than in the UI because the stake is real money to them.
create policy "own trackables" on trackables for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (period is distinct from 'week' and period is distinct from 'month' or caller_level() >= 5)
    and (
      archived_at is null
      or not exists (
        select 1 from goals g where g.trackable_id = trackables.id and g.state = 'active'
      )
    )
  );

-- v2 Phase 10: league tiers (PLAN.md §7, §9, §13 item 10).

alter table league_standings enable row level security;

-- Phase S: SELECT-only. Tier is a competitive standing settled by the
-- security-definer fn_sync_league; when this was `for all` a client could
-- simply insert itself a Diamond row.
drop policy if exists "own league standings" on league_standings;
create policy "own league standings" on league_standings for select
  using (user_id = auth.uid());

-- v3 Gap #3: quest claims are per-user; the reward crediting is done by the
-- security-definer fn_claim_quest.
--
-- Phase S: SELECT-only. The old `for all` let a client insert its own
-- quest_claims row directly — which, combined with the then-writable
-- coin_ledger, meant claiming a reward without ever meeting the goal. The
-- client only ever needs to READ its claim history; fn_claim_quest writes it.
alter table quest_claims enable row level security;

drop policy if exists "own quest claims" on quest_claims;
create policy "own quest claims" on quest_claims for select
  using (user_id = auth.uid());

-- v2 Phase 11: cosmetics (PLAN.md §9 milestone cosmetics, §13 item 11).
--
-- Replaces the Phase 1 "own profile" policy (which had no WITH CHECK, so a
-- client could set any avatar_color/title_id directly via PostgREST). The
-- gate is enforced HERE, not in an RPC — an RPC would be bypassable while the
-- table stayed open, exactly the mistake the trackables level-5 gate avoids
-- by living in RLS. Levels never decrease (PLAN.md §7), and defaults are
-- level-1 (violet/novice), so a display-name-only update — which re-validates
-- the row's unchanged cosmetic values — always still passes. Unknown ids map
-- to unlock level 9999 (constants.sql), so a tampered id fails the same gate.
-- Placed at the end of this file so caller_level() and the *_unlock_level
-- functions (constants.sql, applied first) already exist.
drop policy if exists "own profile" on profiles;

-- Phase P: a title may now be reached EITHER by level OR by an explicit grant
-- (earned by completing a staked pledge).
--
-- The parentheses around the title clause are load-bearing. `AND` binds tighter
-- than `OR`, so writing
--     ... and caller_level() >= title_unlock_level(title_id) or exists (...)
-- would parse as
--     (id = auth.uid() and ...all three gates...) OR exists (...)
-- — meaning anyone holding ANY grant could satisfy the whole policy and update
-- ANOTHER USER's profile, bypassing id = auth.uid() and the avatar/card-skin
-- gates too. Keep the OR bracketed.
--
-- `marathoner` carries sentinel unlock level 9999, so the level arm can never
-- satisfy it and the grant arm is the only way in. Unknown/tampered ids still
-- fall to the same 9999 backstop.
create policy "own profile" on profiles for all
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and caller_level() >= avatar_color_unlock_level(avatar_color)
    and (
      caller_level() >= title_unlock_level(title_id)
      or exists (
        select 1 from title_grants g
        where g.user_id = auth.uid() and g.title_id = profiles.title_id
      )
    )
    and caller_level() >= card_skin_unlock_level(card_skin)
  );

-- Phase R/P: long-horizon goals, now STAKED pledges.
--
-- Phase R shipped these as a read-only lens over completions, and the comment
-- here said they need no security-definer RPC because they don't move coins.
-- Phase P made that false: a goal now holds a real coin stake, pays checkpoints
-- back, and grants a title. So this is SELECT-only like the rest of the economy
-- — all writes go through the pledge RPCs.
--
-- Leaving it `for all` would have been fatal: a client could PATCH
-- {checkpoints_banked: 0} and re-bank the same checkpoints forever, or POST a
-- goal with {staked_coins: 5000} that no `pledge` debit ever paid for, then
-- bank it out. `fn_create_pledge` being security definer is irrelevant while
-- the table itself stays writable — the same mistake this file warns about
-- above for cosmetics.
alter table goals enable row level security;

drop policy if exists "own goals" on goals;
create policy "own goals" on goals for select
  using (user_id = auth.uid());

-- Legacy Phase-R rows predate staking: they backfill to staked_coins = 0 and
-- state = 'active', which would leave them bankable — paying 0 coins but still
-- granting the `marathoner` title for free, and blocking a real pledge on the
-- same habit via the exclusion constraint. Retire them before the constraints
-- below can reject them. Idempotent: only touches rows that never staked.
update goals set state = 'forfeited', settled_at = now()
  where state = 'active' and staked_coins = 0 and ends_on < current_date;

alter table goals drop constraint if exists goals_state_valid;
alter table goals add constraint goals_state_valid
  check (state in ('active', 'kept', 'forfeited'));

alter table goals drop constraint if exists goals_staked_coins_non_negative;
alter table goals add constraint goals_staked_coins_non_negative check (staked_coins >= 0);

alter table goals drop constraint if exists goals_checkpoints_banked_in_range;
alter table goals add constraint goals_checkpoints_banked_in_range
  check (checkpoints_banked between 0 and goal_checkpoint_count());

-- target_count >= goal_target_min() is a COIN-PRINTER guard, not ergonomics.
-- Checkpoint i's threshold is ceil(target * i / 4), so at target 1 all four
-- thresholds are 1: a single completion returns the entire stake plus the
-- bonus, and (since terminal goals no longer block a new pledge) that repeats
-- daily. The floor also keeps the four thresholds genuinely distinct.
-- Phase R rows created before this floor existed are grandfathered by the
-- `not valid` clause — the constraint applies to new writes only, and every
-- write now goes through an RPC that enforces the same rule.
alter table goals drop constraint if exists goals_target_count_positive;
alter table goals drop constraint if exists goals_target_count_min;
alter table goals add constraint goals_target_count_min
  check (target_count >= goal_target_min()) not valid;

-- An unreachable target is punitive once money is staked, so a pledge needs a
-- window long enough to actually hit its target.
alter table goals drop constraint if exists goals_min_window;
alter table goals add constraint goals_min_window
  check (ends_on - starts_on + 1 >= goal_min_window_days()) not valid;

-- Basic sanity constraints — cheap, and catch a malformed row from any
-- direct REST call, not just this app's own form validation.
alter table goals drop constraint if exists goals_ends_on_after_starts_on;
alter table goals add constraint goals_ends_on_after_starts_on check (ends_on >= starts_on);

-- goals_target_count_positive (target_count > 0) was Phase R's floor. Phase P's
-- goals_target_count_min (>= goal_target_min()) strictly supersedes it, so it's
-- dropped rather than re-added — keeping both would leave the real rule stated
-- in two places with the weaker one looking authoritative.
alter table goals drop constraint if exists goals_target_count_positive;

-- At most one goal per trackable with an overlapping [starts_on, ends_on]
-- window — enforced as a real constraint, not just an app-side check-then-
-- insert (which can't see two future-dated goals that don't yet overlap
-- "today", and is a TOCTOU race regardless). btree_gist lets a GiST
-- exclusion constraint use "=" alongside the range-overlap operator.
create extension if not exists btree_gist;

-- PARTIAL since Phase P: only ACTIVE pledges may not overlap. Terminal rows
-- (kept/forfeited) are settlement records that must be retained, and an
-- unconditional constraint would let a finished pledge block a new one on the
-- same habit forever — which Phase R worked around by DELETING the old goal, a
-- refund-by-abandonment exploit once a stake is involved.
--
-- The drop reuses the EXACT original name: if it didn't, the old unconditional
-- constraint would survive re-apply and keep blocking.
alter table goals drop constraint if exists goals_no_overlapping_windows;
alter table goals add constraint goals_no_overlapping_windows
  exclude using gist (trackable_id with =, daterange(starts_on, ends_on, '[]') with &&)
  where (state = 'active');

-- Phase P: titles EARNED by completing a staked pledge, rather than unlocked
-- by level. SELECT-own only — there is deliberately NO insert/update/delete
-- policy, so the only writer is the security-definer pledge settlement. A
-- self-grantable title would make the whole stake pointless.
alter table title_grants enable row level security;

drop policy if exists "own title grants" on title_grants;
create policy "own title grants" on title_grants for select
  using (user_id = auth.uid());

-- =========================================================================
-- Money — P1a (PLAN-money.md)
--
-- Every money row is personal in P1a. group_id is forced to null on every
-- client-writable table until P1b ships household sharing together with the
-- two-member group lock: fn_join_group has no member cap, so a leaked invite
-- code would otherwise expose household spending to a stranger.
--
-- transactions, payee_rules and unparsed_messages are SELECT-only for
-- clients. They are written by the ingest Edge Function (service role,
-- bypasses RLS) and, from P1b, by triage RPCs. ingest_tokens has NO client
-- policy at all: the only read path is fn_list_ingest_tokens, which never
-- returns token_hash.
-- =========================================================================
alter table categories        enable row level security;
alter table budgets           enable row level security;
alter table transactions      enable row level security;
alter table payee_rules       enable row level security;
alter table ingest_tokens     enable row level security;
alter table unparsed_messages enable row level security;

drop policy if exists "own categories"        on categories;
drop policy if exists "own budgets"           on budgets;
drop policy if exists "own transactions"      on transactions;
drop policy if exists "own payee rules"       on payee_rules;
drop policy if exists "own unparsed messages" on unparsed_messages;

-- WITH CHECK is explicit on purpose: a FOR ALL policy without it reuses
-- USING as the write check, which is how Phase S's coin mint happened.
create policy "own categories" on categories for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and group_id is null);

-- category_id null = a cap on all spending (PLAN-goals.md §2).
create policy "own budgets" on budgets for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and group_id is null
    and (category_id is null or category_id in (select c.id from categories c where c.user_id = auth.uid()))
  );

create policy "own transactions"      on transactions      for select using (user_id = auth.uid());
create policy "own payee rules"       on payee_rules       for select using (user_id = auth.uid());
create policy "own unparsed messages" on unparsed_messages for select using (user_id = auth.uid());

-- Enum and range CHECKs (drizzle's DSL can't express them; same pattern as goals).
alter table categories drop constraint if exists categories_kind_valid;
alter table categories add constraint categories_kind_valid
  check (kind in ('expense', 'fixed', 'saving', 'income', 'transfer'));
alter table categories drop constraint if exists categories_visibility_valid;
alter table categories add constraint categories_visibility_valid
  check (default_visibility in ('household', 'private'));
alter table categories drop constraint if exists categories_has_owner;
alter table categories add constraint categories_has_owner
  check (user_id is not null or group_id is not null);

alter table budgets drop constraint if exists budgets_amount_positive;
alter table budgets add constraint budgets_amount_positive check (amount_paise > 0);
alter table budgets drop constraint if exists budgets_period_valid;
alter table budgets add constraint budgets_period_valid check (period in ('month'));
alter table budgets drop constraint if exists budgets_kind_valid;
alter table budgets add constraint budgets_kind_valid check (kind in ('fixed', 'variable', 'fun'));
-- A card budget (PLAN-card-budget.md) counts every card payment, so it has no category.
alter table budgets drop constraint if exists budgets_instrument_valid;
alter table budgets add constraint budgets_instrument_valid check (instrument is null or instrument in ('card'));
alter table budgets drop constraint if exists budgets_scope_valid;
alter table budgets add constraint budgets_scope_valid check (instrument is null or category_id is null);

alter table transactions drop constraint if exists transactions_amount_positive;
alter table transactions add constraint transactions_amount_positive check (amount_paise > 0);
alter table transactions drop constraint if exists transactions_direction_valid;
alter table transactions add constraint transactions_direction_valid
  check (direction in ('debit', 'credit'));
alter table transactions drop constraint if exists transactions_instrument_valid;
alter table transactions add constraint transactions_instrument_valid
  check (instrument in ('account', 'card', 'cash', 'unknown'));
alter table transactions drop constraint if exists transactions_channel_valid;
alter table transactions add constraint transactions_channel_valid
  check (channel in ('upi', 'upi_mandate', 'card_upi', 'neft', 'card_refund', 'manual', 'sheet'));
alter table transactions drop constraint if exists transactions_status_valid;
alter table transactions add constraint transactions_status_valid
  check (status in ('inbox', 'confirmed', 'transfer', 'ignored'));
alter table transactions drop constraint if exists transactions_visibility_valid;
alter table transactions add constraint transactions_visibility_valid
  check (visibility in ('private', 'household'));
alter table transactions drop constraint if exists transactions_source_valid;
alter table transactions add constraint transactions_source_valid
  check (source in ('sms', 'email', 'sheet', 'statement', 'manual'));
alter table transactions drop constraint if exists transactions_last4_shape;
alter table transactions add constraint transactions_last4_shape
  check (last4 is null or last4 ~ '^[0-9]{4}$');

alter table unparsed_messages drop constraint if exists unparsed_source_valid;
alter table unparsed_messages add constraint unparsed_source_valid check (source in ('sms', 'email'));

create index if not exists transactions_user_occurred_idx on transactions (user_id, occurred_on desc);
create index if not exists transactions_user_status_idx   on transactions (user_id, status);
-- The retention sweep runs on every ingest call; these keep it an index scan.
create index if not exists transactions_raw_expiry_idx on transactions (raw_expires_at) where raw_expires_at is not null;
create index if not exists unparsed_expiry_idx         on unparsed_messages (expires_at);

-- Money — P1b: who sorted a payment. 'hand' = tapped in the sort screen,
-- 'rule' = filed by a payee rule from the sort screen. Ingest-time rule
-- filing leaves it null (status and category already say it was filed).
alter table transactions drop constraint if exists transactions_filed_by_valid;
alter table transactions add constraint transactions_filed_by_valid
  check (filed_by is null or filed_by in ('hand', 'rule'));
create index if not exists transactions_inbox_idx on transactions (user_id, payee_key) where status = 'inbox';
create index if not exists transactions_match_keys_idx on transactions using gin (match_keys);

-- Money — income (PLAN-income.md): a rule files payments both ways ('any')
-- or only money coming in ('credit'). Income categories take credits only;
-- the filing RPCs and fn_check_manual_input enforce that.
alter table payee_rules drop constraint if exists payee_rules_applies_to_valid;
alter table payee_rules add constraint payee_rules_applies_to_valid check (applies_to in ('any', 'credit'));

-- =========================================================================
-- Money — goals (PLAN-goals.md)
-- =========================================================================
-- Budget pledges and inbox clears pay coins, so they are SELECT-only and
-- written by RPCs. Savings goals and contributions pay no coins (milestone
-- titles are granted by an RPC that recomputes progress), so the owner writes
-- them directly. Budgets with a null category (a cap on all spending) are
-- allowed by "own budgets" above.

alter table budget_pledges        enable row level security;
alter table savings_goals         enable row level security;
alter table savings_contributions enable row level security;
alter table money_inbox_clears    enable row level security;

drop policy if exists "own budget pledges" on budget_pledges;
create policy "own budget pledges" on budget_pledges for select using (user_id = auth.uid());
drop policy if exists "own inbox clears" on money_inbox_clears;
create policy "own inbox clears" on money_inbox_clears for select using (user_id = auth.uid());
drop policy if exists "own savings goals" on savings_goals;
create policy "own savings goals" on savings_goals for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
drop policy if exists "own savings contributions" on savings_contributions;
create policy "own savings contributions" on savings_contributions for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and goal_id in (select g.id from savings_goals g where g.user_id = auth.uid()));

alter table budget_pledges drop constraint if exists budget_pledges_state_valid;
alter table budget_pledges add constraint budget_pledges_state_valid check (state in ('active', 'kept', 'forfeited'));
alter table budget_pledges drop constraint if exists budget_pledges_month_first;
alter table budget_pledges add constraint budget_pledges_month_first check (extract(day from month) = 1);
alter table budget_pledges drop constraint if exists budget_pledges_amount_positive;
alter table budget_pledges add constraint budget_pledges_amount_positive check (amount_paise > 0);
alter table savings_goals drop constraint if exists savings_goals_valid;
alter table savings_goals add constraint savings_goals_valid check (
  target_paise > 0 and target_paise <= 100000000000
  and char_length(btrim(name)) between 1 and 60
  and target_on >= starts_on
);
alter table savings_contributions drop constraint if exists savings_contributions_valid;
alter table savings_contributions add constraint savings_contributions_valid check (
  amount_paise > 0 and amount_paise <= 100000000000 and char_length(coalesce(note, '')) <= 140
);
create index if not exists budget_pledges_user_idx on budget_pledges (user_id, month);
create index if not exists savings_contributions_goal_idx on savings_contributions (goal_id);

-- =========================================================================
-- Recipes — R1 (PLAN-recipes.md)
--
-- Personal only. pantry_items and recipe_prefs are owner read-write.
-- recipes are written by the recipe Edge Function (service role); the owner
-- can read, rate, mark cooked and delete them. recipe_usage has NO client
-- policy: only fn_recipe_take_call touches it. Every write policy carries an
-- explicit WITH CHECK (the Phase S lesson).
-- =========================================================================
alter table pantry_items enable row level security;
alter table recipes      enable row level security;
alter table recipe_prefs enable row level security;
alter table recipe_usage enable row level security;

drop policy if exists "own pantry"         on pantry_items;
drop policy if exists "own recipes read"   on recipes;
drop policy if exists "own recipes update" on recipes;
drop policy if exists "own recipes delete" on recipes;
drop policy if exists "own recipe prefs"   on recipe_prefs;

create policy "own pantry" on pantry_items for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "own recipes read"   on recipes for select using (user_id = auth.uid());
create policy "own recipes update" on recipes for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
create policy "own recipes delete" on recipes for delete using (user_id = auth.uid());

-- The linked habit must be the owner's own (trackables RLS hides others' rows from the subquery).
create policy "own recipe prefs" on recipe_prefs for all
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (cook_trackable_id is null or cook_trackable_id in (select t.id from trackables t where t.user_id = auth.uid()))
  );

alter table pantry_items drop constraint if exists pantry_items_name_len;
alter table pantry_items add constraint pantry_items_name_len check (char_length(name) between 1 and 40);
alter table pantry_items drop constraint if exists pantry_items_source_valid;
alter table pantry_items add constraint pantry_items_source_valid check (source in ('manual', 'photo', 'order'));
-- Groceries (PLAN-groceries.md). The unit list mirrors GROCERY_UNITS in src/features/recipes/constants.ts (a test checks).
alter table pantry_items drop constraint if exists pantry_items_unit_valid;
alter table pantry_items add constraint pantry_items_unit_valid check (unit is null or unit in ('g', 'kg', 'ml', 'L', 'pcs', 'dozen', 'pack', 'bunch'));
alter table pantry_items drop constraint if exists pantry_items_quantity_range;
alter table pantry_items add constraint pantry_items_quantity_range check (quantity is null or (quantity > 0 and quantity <= 99999));

-- Zepto order lines and product rules (PLAN-groceries.md, G2). Lines are
-- written only by the importer script (no insert policy); the owner reads
-- them and sorts them. Rules are the owner's.
alter table grocery_lines enable row level security;
alter table grocery_rules enable row level security;
drop policy if exists "own grocery lines"      on grocery_lines;
drop policy if exists "sort own grocery lines" on grocery_lines;
drop policy if exists "own grocery rules"      on grocery_rules;
create policy "own grocery lines" on grocery_lines for select using (user_id = auth.uid());
create policy "sort own grocery lines" on grocery_lines for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own grocery rules" on grocery_rules for all using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table grocery_lines drop constraint if exists grocery_lines_status_valid;
alter table grocery_lines add constraint grocery_lines_status_valid check (status in ('inbox', 'added', 'not_food'));
alter table grocery_lines drop constraint if exists grocery_lines_source_valid;
alter table grocery_lines add constraint grocery_lines_source_valid check (source in ('zepto'));
alter table grocery_lines drop constraint if exists grocery_lines_unit_valid;
alter table grocery_lines add constraint grocery_lines_unit_valid check (unit is null or unit in ('g', 'kg', 'ml', 'L', 'pcs', 'dozen', 'pack', 'bunch'));
alter table grocery_lines drop constraint if exists grocery_lines_sizes;
alter table grocery_lines add constraint grocery_lines_sizes check (
  units between 1 and 999 and price_paise >= 0 and char_length(product) between 1 and 300 and char_length(pack) <= 80
  and (item_name is null or char_length(item_name) between 1 and 40));
alter table grocery_rules drop constraint if exists grocery_rules_has_target;
alter table grocery_rules add constraint grocery_rules_has_target check (not_food or item_name is not null);
alter table grocery_rules drop constraint if exists grocery_rules_sizes;
alter table grocery_rules add constraint grocery_rules_sizes check (
  char_length(product_key) between 1 and 300 and (item_name is null or char_length(item_name) between 1 and 40));

alter table recipes drop constraint if exists recipes_rating_valid;
alter table recipes add constraint recipes_rating_valid check (rating in (-1, 0, 1));
alter table recipes drop constraint if exists recipes_cooked_count_valid;
alter table recipes add constraint recipes_cooked_count_valid check (cooked_count >= 0);
alter table recipes drop constraint if exists recipes_minutes_valid;
alter table recipes add constraint recipes_minutes_valid check (minutes between 1 and 45);
alter table recipes drop constraint if exists recipes_title_len;
alter table recipes add constraint recipes_title_len check (char_length(title) between 1 and 80);
alter table recipes drop constraint if exists recipes_body_size;
alter table recipes add constraint recipes_body_size check (pg_column_size(body) <= 16384);

alter table recipe_prefs drop constraint if exists recipe_prefs_diet_valid;
alter table recipe_prefs add constraint recipe_prefs_diet_valid check (diet in ('veg', 'egg', 'nonveg'));
alter table recipe_prefs drop constraint if exists recipe_prefs_spice_valid;
alter table recipe_prefs add constraint recipe_prefs_spice_valid check (spice in ('mild', 'medium', 'hot'));
alter table recipe_prefs drop constraint if exists recipe_prefs_servings_valid;
alter table recipe_prefs add constraint recipe_prefs_servings_valid check (servings between 1 and 8);

create index if not exists recipes_user_created_idx on recipes (user_id, created_at desc);

-- Bank balance (PLAN-balance.md): the owner reads, adds and removes their own
-- known balances. No update: a correction is a new row, so the history stays.
alter table account_balances enable row level security;
drop policy if exists "own balances read"   on account_balances;
drop policy if exists "own balances add"    on account_balances;
drop policy if exists "own balances remove" on account_balances;
create policy "own balances read"   on account_balances for select using (user_id = auth.uid());
create policy "own balances add"    on account_balances for insert with check (user_id = auth.uid());
create policy "own balances remove" on account_balances for delete using (user_id = auth.uid());
alter table account_balances drop constraint if exists account_balances_source_valid;
alter table account_balances add constraint account_balances_source_valid check (source in ('statement', 'you', 'sms'));
alter table account_balances drop constraint if exists account_balances_last4_valid;
alter table account_balances add constraint account_balances_last4_valid check (last4 ~ '^[0-9]{4}$');
create index if not exists account_balances_user_asof_idx on account_balances (user_id, last4, as_of desc);

-- Review batch 1 (16 Dec 2026): coin CHECKs, so no write path can mint coins.
-- The caps come from constants.ts via generated/constants.sql.
alter table trackables drop constraint if exists trackables_coin_value_range;
alter table trackables add constraint trackables_coin_value_range check (coin_value between 1 and coin_value_max());
alter table rewards drop constraint if exists rewards_cost_positive;
alter table rewards add constraint rewards_cost_positive check (cost > 0);
alter table reward_contributions drop constraint if exists reward_contributions_amount_positive;
alter table reward_contributions add constraint reward_contributions_amount_positive check (amount > 0);
alter table goals drop constraint if exists goals_staked_coins_max;
alter table goals add constraint goals_staked_coins_max check (staked_coins <= goal_stake_max());

-- Review batch 3 (16 Dec 2026): freeze bridges. Written only by
-- fn_complete_trackable (security definer), so clients get SELECT and nothing else.
alter table freeze_bridges enable row level security;
drop policy if exists "own freeze bridges" on freeze_bridges;
create policy "own freeze bridges" on freeze_bridges for select using (user_id = auth.uid());
create index if not exists freeze_bridges_user_day_idx on freeze_bridges (user_id, bridged_on);
-- Undo deletes a completion; the cascade finds its bridges by this column.
create index if not exists freeze_bridges_completion_idx on freeze_bridges (completion_id);

-- Every balance check and fn_wallet sums the ledger by user, which had only
-- its primary key.
create index if not exists coin_ledger_user_idx on coin_ledger (user_id);
