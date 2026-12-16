-- Phase 2 server-authoritative mutations. Depends on generated/constants.sql
-- having been applied first (difficulty_base, combo_multiplier, task_coins,
-- level_info). Run via `npm run db:apply-sql`.

-- "Today" is always decided server-side, in UTC, matching the gamification
-- lib's UTC-anchored ISODate convention (src/features/gamification/dates.ts).
-- Never trust a client-supplied date here — that would let a client fake streaks.
create or replace function public.current_app_date()
returns date
language sql
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select (now() at time zone 'utc')::date;
$$;

-- No CHECK constraint existed on coin_ledger.kind at all (schema.ts only
-- documents the allowed values in a comment) — adding one now, including
-- 'undo' for fn_undo_completion's compensating ledger entries.
alter table coin_ledger drop constraint if exists coin_ledger_kind_check;
alter table coin_ledger add constraint coin_ledger_kind_check
  check (kind in (
    'earn', 'redeem', 'contribute', 'undo', 'quest',
    -- Phase P, staked pledges. 'pledge' is the negative stake taken up front;
    -- 'pledge_return' credits a banked checkpoint; 'pledge_bonus' the
    -- completion bonus. 'pledge_forfeit' is deliberately a ZERO-delta row: the
    -- stake was already debited at creation, so forfeiting costs nothing
    -- further — but without a row the original −50 would be unexplainable from
    -- the ledger alone, and fn_settle_goal would have no audit trail.
    'pledge', 'pledge_return', 'pledge_bonus', 'pledge_forfeit'
  ));

create index if not exists completions_user_date_idx on completions (user_id, completed_on);

-- v2 Phase 3: week/month quota recurrence (PLAN.md §7). Mirror of
-- src/features/gamification/dates.ts's weekStart/monthStart/prevPeriodStart —
-- date_trunc('week', ...) is Postgres's own Monday-start ISO week, matching
-- the TS lib's convention exactly.
create or replace function public.period_end(p_start date, p_period text)
returns date
language sql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
  select case p_period
    when 'week' then p_start + 7
    when 'month' then (p_start + interval '1 month')::date
  end;
$$;

create or replace function public.prev_period_start(p_start date, p_period text)
returns date
language sql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
  select case p_period
    when 'week' then p_start - 7
    when 'month' then (p_start - interval '1 month')::date
  end;
$$;

-- Review batch 3: freeze tokens go only to a gap the streak continues past.
-- The walks used to bridge whatever miss they reached while tokens lasted, so
-- the gap before a streak even began cost a token, every day. These look back
-- from a missed day (or period) over the run of misses: true only when a done
-- or bridged one lies behind it and the tokens cover the whole run. Internal
-- to fn_complete_trackable, never called by clients.
create or replace function public.day_gap_bridgeable(p_trackable trackables, p_from date, p_tokens int)
returns boolean
language plpgsql
stable
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_day date := p_from;
  v_gap int := 0;
begin
  for i in 0 .. 3999 loop
    exit when v_day < p_trackable.created_at::date;
    if p_trackable.weekdays is null or array_length(p_trackable.weekdays, 1) is null
       or extract(dow from v_day)::int = any(p_trackable.weekdays) then
      if exists(select 1 from completions where trackable_id = p_trackable.id and completed_on = v_day)
         or exists(select 1 from freeze_bridges where trackable_id = p_trackable.id and bridged_on = v_day) then
        return true;
      end if;
      v_gap := v_gap + 1;
      if v_gap > p_tokens then
        return false;
      end if;
    end if;
    v_day := v_day - 1;
  end loop;
  return false;
end;
$$;

create or replace function public.period_gap_bridgeable(p_trackable trackables, p_from date, p_tokens int)
returns boolean
language plpgsql
stable
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_start date := p_from;
  v_gap int := 0;
begin
  for i in 0 .. 599 loop
    exit when v_start < p_trackable.created_at::date;
    if (select count(*) from completions
        where trackable_id = p_trackable.id and completed_on >= v_start
          and completed_on < period_end(v_start, p_trackable.period)) >= p_trackable.quota
       or exists(select 1 from freeze_bridges where trackable_id = p_trackable.id and bridged_on = v_start) then
      return true;
    end if;
    v_gap := v_gap + 1;
    if v_gap > p_tokens then
      return false;
    end if;
    v_start := prev_period_start(v_start, p_trackable.period);
  end loop;
  return false;
end;
$$;

revoke execute on function public.day_gap_bridgeable(trackables, date, int) from public, anon, authenticated;
revoke execute on function public.period_gap_bridgeable(trackables, date, int) from public, anon, authenticated;

create or replace function public.fn_complete_trackable(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_trackable   trackables;
  v_existing    completions;
  v_completion_id uuid;
  v_cursor      date;
  v_streak      int;
  v_is_scheduled boolean;
  v_is_done     boolean;
  v_period_start date;
  v_count_in_period int;
  v_xp          int;
  v_coins       int;
  v_freeze_balance  int;
  v_freeze_spent    int := 0;
  v_freeze_granted  int := 0;
  -- Days (or period starts) this completion bridges. Recorded in
  -- freeze_bridges once the completion row exists, so the next walk counts
  -- them as done instead of paying for the same gap again (review batch 3).
  v_bridged         date[] := '{}';
  v_total_xp_before int;
  v_level_before    int;
  v_level_after     int;
begin
  -- Serialises this user's coin-moving RPCs against each other. Without it,
  -- two concurrent calls can both pass a balance check on the same funds
  -- (read-committed lets both read the pre-debit total). Every coin-moving
  -- function in this file takes this same lock first, so they queue per-user.
  perform 1 from profiles where id = auth.uid() for update;

  -- Ownership is checked EXPLICITLY, not via RLS: this function is security
  -- definer (it must be, since the client can no longer write completions or
  -- coin_ledger itself), so RLS no longer filters these reads for us.
  select * into v_trackable from trackables where id = p_id and user_id = auth.uid();
  if not found then
    raise exception 'trackable not found';
  end if;

  -- Guarantees a row exists so every read below can be a plain SELECT.
  insert into freeze_tokens (user_id, balance) values (auth.uid(), 0) on conflict (user_id) do nothing;

  -- Idempotency check runs BEFORE the archived-at guard: completing a task
  -- archives it in the same write, so a same-day retry must replay the
  -- cached result, not fail with "trackable is archived".
  select * into v_existing from completions
    where trackable_id = p_id and user_id = auth.uid() and completed_on = current_app_date();
  if found then
    select balance into v_freeze_balance from freeze_tokens where user_id = auth.uid();
    return jsonb_build_object(
      'xp', v_existing.xp_earned,
      'coins', v_existing.coins_earned,
      'streak_after', v_existing.streak_after,
      'freeze_tokens', v_freeze_balance,
      'level', to_jsonb((select li from level_info(
        (select coalesce(sum(xp_earned), 0)::int from completions where user_id = auth.uid())
      ) li))
    );
  end if;

  if v_trackable.archived_at is not null then
    raise exception 'trackable is archived';
  end if;

  v_total_xp_before := (select coalesce(sum(xp_earned), 0)::int from completions where user_id = auth.uid());

  if v_trackable.kind = 'habit' then
    select balance into v_freeze_balance from freeze_tokens where user_id = auth.uid();

    if v_trackable.period = 'week' or v_trackable.period = 'month' then
      -- Period-granular walk mirroring streak.ts's currentStreakForPeriod:
      -- a period counts once its completions-so-far reach quota, including
      -- the current still-open one. Freeze-bridges one under-quota PRIOR
      -- (fully elapsed) period, same mechanic as the day-walk below.
      v_period_start := case v_trackable.period
        when 'week' then date_trunc('week', current_app_date())::date
        else date_trunc('month', current_app_date())::date
      end;
      v_streak := 0;

      -- +1 for the completion about to be inserted below (not in the table yet).
      v_count_in_period := 1 + (
        select count(*) from completions
        where trackable_id = p_id
          and completed_on >= v_period_start
          and completed_on < period_end(v_period_start, v_trackable.period)
      );
      if v_count_in_period >= v_trackable.quota then
        v_streak := v_streak + 1;
      end if;
      v_period_start := prev_period_start(v_period_start, v_trackable.period);

      for i in 0 .. 599 loop -- mirrors streak.ts's MAX_LOOKBACK_PERIODS
        exit when v_period_start < v_trackable.created_at::date;
        v_count_in_period := (
          select count(*) from completions
          where trackable_id = p_id
            and completed_on >= v_period_start
            and completed_on < period_end(v_period_start, v_trackable.period)
        );
        if v_count_in_period >= v_trackable.quota
           or exists(select 1 from freeze_bridges where trackable_id = p_id and bridged_on = v_period_start) then
          v_streak := v_streak + 1;
        elsif v_freeze_balance - v_freeze_spent > 0
              and period_gap_bridgeable(v_trackable, v_period_start, v_freeze_balance - v_freeze_spent) then
          v_freeze_spent := v_freeze_spent + 1;
          v_bridged := v_bridged || v_period_start;
          v_streak := v_streak + 1;
        else
          exit;
        end if;
        v_period_start := prev_period_start(v_period_start, v_trackable.period);
      end loop;
    else
      -- Streak walk mirrors src/features/gamification/streak.ts's currentStreak,
      -- extended with freeze-token bridging: today counts as done without a
      -- prior insert (the TS lib's "grace" branch never applies here), and a
      -- missed scheduled day is bridged — streak continues uninterrupted,
      -- one token spent — if a token is still available.
      v_cursor := current_app_date();
      v_streak := 0;
      for i in 0 .. 3999 loop -- mirrors streak.ts's MAX_LOOKBACK
        -- A day before the trackable existed isn't a missed day — there was
        -- nothing to do. Stop (don't break-vs-bridge a day that was never real).
        exit when v_cursor < v_trackable.created_at::date;
        v_is_scheduled := v_trackable.weekdays is null
                           or array_length(v_trackable.weekdays, 1) is null
                           or extract(dow from v_cursor)::int = any(v_trackable.weekdays);
        if v_is_scheduled then
          v_is_done := (v_cursor = current_app_date())
                        or exists(select 1 from completions
                                  where trackable_id = p_id and completed_on = v_cursor)
                        or exists(select 1 from freeze_bridges
                                  where trackable_id = p_id and bridged_on = v_cursor);
          if v_is_done then
            v_streak := v_streak + 1;
          elsif v_freeze_balance - v_freeze_spent > 0
                and day_gap_bridgeable(v_trackable, v_cursor, v_freeze_balance - v_freeze_spent) then
            v_freeze_spent := v_freeze_spent + 1;
            v_bridged := v_bridged || v_cursor;
            v_streak := v_streak + 1;
          else
            exit;
          end if;
        end if;
        v_cursor := v_cursor - 1;
      end loop;
    end if;

    v_xp := round(difficulty_base(v_trackable.difficulty) * combo_multiplier(v_streak));
    v_coins := v_trackable.coin_value; -- flat, editable per habit

    -- Only habits earn XP, so only habits can cross a level boundary.
    v_level_before := (select level from level_info(v_total_xp_before));
    v_level_after := (select level from level_info(v_total_xp_before + v_xp));
    v_freeze_granted := tokens_earned_between_levels(v_level_before, v_level_after);
  else -- task
    v_xp := 0;
    v_streak := 0;
    v_coins := task_coins(v_trackable.difficulty); -- always derived fresh from difficulty
  end if;

  begin
    insert into completions (trackable_id, user_id, completed_on, xp_earned, coins_earned, streak_after, freeze_spent, freeze_granted)
      values (p_id, auth.uid(), current_app_date(), v_xp, v_coins, v_streak, v_freeze_spent, v_freeze_granted)
      returning id into v_completion_id;
  exception when unique_violation then
    -- Lost a race with a concurrent identical call; replay the idempotent result.
    select * into v_existing from completions
      where trackable_id = p_id and completed_on = current_app_date();
    select balance into v_freeze_balance from freeze_tokens where user_id = auth.uid();
    return jsonb_build_object(
      'xp', v_existing.xp_earned,
      'coins', v_existing.coins_earned,
      'streak_after', v_existing.streak_after,
      'freeze_tokens', v_freeze_balance,
      'level', to_jsonb((select li from level_info(
        (select coalesce(sum(xp_earned), 0)::int from completions where user_id = auth.uid())
      ) li))
    );
  end;

  insert into coin_ledger (user_id, delta, kind, ref_id)
    values (auth.uid(), v_coins, 'earn', v_completion_id);

  -- Tied to this completion: undoing it deletes these rows (on delete cascade)
  -- as fn_undo_completion refunds the tokens.
  insert into freeze_bridges (trackable_id, user_id, bridged_on, completion_id)
    select p_id, auth.uid(), d, v_completion_id from unnest(v_bridged) d
    on conflict (trackable_id, bridged_on) do nothing;

  if v_freeze_spent > 0 or v_freeze_granted > 0 then
    update freeze_tokens
      set balance = greatest(0, least(freeze_token_max_balance(), balance - v_freeze_spent + v_freeze_granted))
      where user_id = auth.uid()
      returning balance into v_freeze_balance;
  else
    select balance into v_freeze_balance from freeze_tokens where user_id = auth.uid();
  end if;

  if v_trackable.kind = 'task' then
    update trackables set archived_at = now() where id = p_id;
  end if;

  return jsonb_build_object(
    'xp', v_xp,
    'coins', v_coins,
    'streak_after', v_streak,
    'freeze_tokens', v_freeze_balance,
    'level', to_jsonb((select li from level_info(
      (select coalesce(sum(xp_earned), 0)::int from completions where user_id = auth.uid())
    ) li))
  );
end;
$$;

create or replace function public.fn_undo_completion(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_trackable  trackables;
  v_completion completions;
  v_freeze_balance int;
begin
  perform 1 from profiles where id = auth.uid() for update; -- see fn_complete_trackable

  -- Explicit ownership: security definer, so RLS no longer filters these.
  select * into v_trackable from trackables where id = p_id and user_id = auth.uid();
  if not found then
    raise exception 'trackable not found';
  end if;

  select * into v_completion from completions
    where trackable_id = p_id and user_id = auth.uid() and completed_on = current_app_date();
  if not found then
    raise exception 'no completion today to undo';
  end if;

  -- Compensating ledger row (not a delete of the original 'earn' row) so
  -- coin_ledger stays an append-only audit trail of what actually happened.
  insert into coin_ledger (user_id, delta, kind, ref_id)
    values (auth.uid(), -v_completion.coins_earned, 'undo', v_completion.id);

  delete from completions where id = v_completion.id;

  -- Reverse whatever THIS completion did to the freeze balance: refund any
  -- spent token, revoke any granted one. Stored on the completion row itself
  -- because other completions may have touched the same balance since.
  insert into freeze_tokens (user_id, balance) values (auth.uid(), 0) on conflict (user_id) do nothing;
  update freeze_tokens
    set balance = greatest(0, least(freeze_token_max_balance(),
      balance + v_completion.freeze_spent - v_completion.freeze_granted))
    where user_id = auth.uid()
    returning balance into v_freeze_balance;

  if v_trackable.kind = 'task' then
    update trackables set archived_at = null where id = p_id; -- symmetric with complete's archive
  end if;

  return jsonb_build_object(
    'xp', -v_completion.xp_earned,
    'coins', -v_completion.coins_earned,
    'freeze_tokens', v_freeze_balance,
    'level', to_jsonb((select li from level_info(
      (select coalesce(sum(xp_earned), 0)::int from completions where user_id = auth.uid())
    ) li))
  );
end;
$$;

create or replace function public.fn_redeem_reward(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_reward  rewards;
  v_balance int;
begin
  perform 1 from profiles where id = auth.uid() for update; -- see fn_complete_trackable

  -- Read unfiltered (security definer means RLS no longer scopes this), then
  -- branch explicitly. Ordered so the pre-existing error messages are
  -- preserved: a shared reward still reports 'not a personal reward' rather
  -- than collapsing into 'not found'. The ownership check comes last and
  -- deliberately reuses 'reward not found' so it never leaks whether some
  -- other user's reward id exists.
  select * into v_reward from rewards where id = p_id;
  if not found then
    raise exception 'reward not found';
  end if;
  -- Shared rewards go through fn_contribute_to_reward instead — redeeming
  -- one directly would let a single member "buy" it off their own balance,
  -- bypassing the pooled-contribution model (PLAN.md §8). RLS now lets group
  -- members SELECT shared rewards too, so this can no longer rely on the
  -- old "user_id is null is invisible" side effect to keep them apart.
  if v_reward.kind != 'personal' then
    raise exception 'not a personal reward';
  end if;
  if v_reward.user_id is distinct from auth.uid() then
    raise exception 'reward not found'; -- same message: don't leak existence
  end if;
  if v_reward.completed_at is not null then
    raise exception 'reward already redeemed';
  end if;
  -- rewards_cost_positive makes this unreachable; kept so a dropped CHECK
  -- can never turn redeeming into a coin credit.
  if v_reward.cost <= 0 then
    raise exception 'invalid reward cost';
  end if;

  select coalesce(sum(delta), 0) into v_balance from coin_ledger where user_id = auth.uid();
  if v_balance < v_reward.cost then
    raise exception 'insufficient coins';
  end if;

  insert into coin_ledger (user_id, delta, kind, ref_id)
    values (auth.uid(), -v_reward.cost, 'redeem', p_id);
  update rewards set completed_at = now() where id = p_id;

  select coalesce(sum(delta), 0) into v_balance from coin_ledger where user_id = auth.uid();
  return jsonb_build_object('balance', v_balance);
end;
$$;

-- v2 Phase 2: groups + shared rewards (PLAN.md §5, §8, §9).

-- A non-member can't SELECT a group by invite code (RLS restricts that to
-- existing members), so the lookup-and-join has to run as the table owner.
-- The only SECURITY DEFINER function in this codebase — scoped as narrowly
-- as possible: look up by code, no-op if already a member, else insert,
-- return only the group's own public info.
create or replace function public.fn_join_group(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_group groups;
begin
  select * into v_group from groups where invite_code = p_code;
  if not found then
    raise exception 'invalid invite code';
  end if;

  insert into group_members (group_id, user_id) values (v_group.id, auth.uid())
    on conflict (group_id, user_id) do nothing;

  return jsonb_build_object('id', v_group.id, 'name', v_group.name, 'inviteCode', v_group.invite_code);
end;
$$;

create or replace function public.fn_contribute_to_reward(p_reward_id uuid, p_amount int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_reward             rewards;
  v_balance            int;
  v_total_contributed  int;
begin
  perform 1 from profiles where id = auth.uid() for update; -- see fn_complete_trackable

  -- Security definer, so RLS no longer filters this read. Authorisation for a
  -- SHARED reward is group membership rather than row ownership, and that is
  -- already checked explicitly below — which is now the sole gate, not just a
  -- friendlier duplicate of an RLS rejection.
  select * into v_reward from rewards where id = p_reward_id;
  if not found then
    raise exception 'reward not found';
  end if;
  if v_reward.kind != 'shared' then
    raise exception 'not a shared reward';
  end if;
  if v_reward.completed_at is not null then
    raise exception 'reward already unlocked';
  end if;
  if p_amount <= 0 then
    raise exception 'amount must be positive';
  end if;
  -- THE authorisation gate for this function (was a friendlier duplicate of an
  -- RLS rejection; since this became security definer, RLS no longer backs it
  -- up, so this check is load-bearing on its own — do not remove).
  if not exists (
    select 1 from group_members where group_id = v_reward.group_id and user_id = auth.uid()
  ) then
    raise exception 'not a member of this group';
  end if;

  select coalesce(sum(delta), 0) into v_balance from coin_ledger where user_id = auth.uid();
  if v_balance < p_amount then
    raise exception 'insufficient coins';
  end if;

  insert into coin_ledger (user_id, delta, kind, ref_id)
    values (auth.uid(), -p_amount, 'contribute', p_reward_id);
  insert into reward_contributions (reward_id, user_id, amount)
    values (p_reward_id, auth.uid(), p_amount);

  select coalesce(sum(amount), 0) into v_total_contributed
    from reward_contributions where reward_id = p_reward_id;

  if v_total_contributed >= v_reward.cost then
    update rewards set completed_at = now() where id = p_reward_id;
  end if;

  select coalesce(sum(delta), 0) into v_balance from coin_ledger where user_id = auth.uid();

  return jsonb_build_object(
    'contributed', p_amount,
    'totalContributed', v_total_contributed,
    'remainingBalance', v_balance,
    'unlocked', v_total_contributed >= v_reward.cost
  );
end;
$$;

-- fn_sync_league is gone (review batch 1, 16 Dec 2026). It ranked every
-- user's weekly XP for the League board, which is off. league_standings and
-- the league_* constants stay, so League can return without losing its rows.
drop function if exists public.fn_sync_league();
-- Its constant functions went with the League code (review batch 6).
drop function if exists public.league_tiers();
drop function if exists public.league_promote_top();
drop function if exists public.league_relegate_bottom();

-- v3 Gap #3: group shared-streak activity feed.
-- Returns the days each member of a group logged >=1 completion since p_since.
-- SECURITY DEFINER so it can read co-members' activity DAYS only (never habit
-- names/details) while RLS keeps `completions` otherwise owner-private; guarded
-- so only a member of the group may call it. Powers the client-side
-- groupStreak()/membersDoneToday() calc — no cron, and because it derives from
-- completions live, undo needs no special handling.
create or replace function public.fn_group_activity(p_group_id uuid, p_since date)
returns table(user_id uuid, day date)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not exists (
    select 1 from group_members gm where gm.group_id = p_group_id and gm.user_id = auth.uid()
  ) then
    raise exception 'not a member of this group';
  end if;

  return query
    select distinct c.user_id, c.completed_on as day
    from completions c
    join group_members gm on gm.user_id = c.user_id
    where gm.group_id = p_group_id
      and c.completed_on >= p_since;
end;
$$;

-- v3 Gap #3: claim a weekly quest for a coin reward. Server-authoritative — the
-- metric is recomputed here from THIS ISO week's completions (never trusts the
-- client), the reward/goal/window come from the generated quest_* functions
-- (mirrored from constants.ts), and the (user, quest, week) unique constraint +
-- the explicit already-claimed check make it idempotent (one claim per week).
-- Reward is COINS via a 'quest' coin_ledger entry (never XP).
create or replace function public.fn_claim_quest(p_quest_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_metric   text := quest_metric(p_quest_id);
  v_goal     int  := quest_goal(p_quest_id);
  v_reward   int  := quest_reward(p_quest_id);
  v_from     date := quest_active_from(p_quest_id);
  v_until    date := quest_active_until(p_quest_id);
  v_week     date := date_trunc('week', current_app_date())::date;
  v_progress int;
  v_balance  int;
begin
  if v_metric is null then
    raise exception 'unknown quest';
  end if;
  if (v_from is not null and current_app_date() < v_from)
     or (v_until is not null and current_app_date() > v_until) then
    raise exception 'quest not active';
  end if;
  if exists (select 1 from quest_claims where user_id = auth.uid() and quest_id = p_quest_id and week = v_week) then
    raise exception 'already claimed this week';
  end if;

  v_progress := case v_metric
    when 'completions'  then (select count(*)::int from completions where user_id = auth.uid() and completed_on >= v_week)
    when 'active_days'  then (select count(distinct completed_on)::int from completions where user_id = auth.uid() and completed_on >= v_week)
    when 'coins_earned' then (select coalesce(sum(coins_earned), 0)::int from completions where user_id = auth.uid() and completed_on >= v_week)
    -- Money (PLAN-goals.md §4): days this week the inbox was seen empty.
    when 'inbox_clear_days' then (select count(*)::int from money_inbox_clears where user_id = auth.uid() and day >= v_week)
    else 0
  end;
  if v_progress < v_goal then
    raise exception 'quest not complete';
  end if;

  insert into quest_claims (user_id, quest_id, week, reward)
    values (auth.uid(), p_quest_id, v_week, v_reward);
  insert into coin_ledger (user_id, delta, kind) values (auth.uid(), v_reward, 'quest');
  select coalesce(sum(delta), 0) into v_balance from coin_ledger where user_id = auth.uid();

  return jsonb_build_object('reward', v_reward, 'balance', v_balance, 'week', v_week);
end;
$$;

-- ============================================================================
-- Phase P — staked pledges on long-horizon goals.
--
-- Design notes that matter for anyone editing these:
--
--  * All four are SECURITY DEFINER (they write goals/coin_ledger/title_grants,
--    all of which are SELECT-only for clients), which means RLS does NOT filter
--    their reads. Every one therefore checks `user_id = auth.uid()` EXPLICITLY.
--    Without that, a caller could pass someone else's goal id and bank/settle/
--    abandon THEIR pledge.
--
--  * Each takes `for update` on the goal row FIRST. Read-compute-pay-update at
--    READ COMMITTED is otherwise a double-pay: two rapid taps both read
--    checkpoints_banked = 0, both insert a pledge_return, and the second UPDATE
--    just rewrites the same stale value. The lock serialises them.
--
--  * Progress is always RECOMPUTED from completions inside the window. A client
--    never supplies it.
--
--  * Payout uses the CUMULATIVE helpers (goal_checkpoint_payout_total), so
--    banking three checkpoints in one call is identical to banking them singly.
-- ============================================================================

create or replace function public.fn_create_pledge(
  p_trackable_id uuid,
  p_target_count int,
  p_starts_on date,
  p_ends_on date,
  p_staked_coins int
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_trackable trackables;
  v_balance   int;
  v_goal      goals;
begin
  perform 1 from profiles where id = auth.uid() for update;

  select * into v_trackable from trackables where id = p_trackable_id and user_id = auth.uid();
  if not found then
    raise exception 'trackable not found';
  end if;
  if v_trackable.archived_at is not null then
    raise exception 'cannot pledge on an archived habit';
  end if;
  -- Habits only: a task self-archives on its first completion, so a multi-count
  -- target could never be reached and the stake would be stranded.
  if v_trackable.kind <> 'habit' then
    raise exception 'pledges are for habits only';
  end if;

  -- A pledge starts today, by the same UTC day the completions use. A past
  -- start counted completions made before the stake and paid stake + bonus
  -- at once, repeatably (review batch 1). The client always sends today.
  if p_starts_on is distinct from current_app_date() then
    raise exception 'a pledge starts today';
  end if;
  if p_staked_coins < goal_stake_min() then
    raise exception 'stake below minimum';
  end if;
  if p_staked_coins > goal_stake_max() then
    raise exception 'stake above maximum';
  end if;
  if p_target_count < goal_target_min() then
    raise exception 'target below minimum';
  end if;
  if p_ends_on - p_starts_on + 1 < goal_min_window_days() then
    raise exception 'window too short';
  end if;

  select coalesce(sum(delta), 0) into v_balance from coin_ledger where user_id = auth.uid();
  if v_balance < p_staked_coins then
    raise exception 'insufficient coins';
  end if;

  -- Debit first, then insert. If the partial EXCLUDE constraint rejects an
  -- overlapping active pledge, the whole function rolls back — including this
  -- debit — because a plpgsql function body is one implicit transaction.
  insert into coin_ledger (user_id, delta, kind)
    values (auth.uid(), -p_staked_coins, 'pledge');

  insert into goals (user_id, trackable_id, target_count, starts_on, ends_on, staked_coins, state)
    values (auth.uid(), p_trackable_id, p_target_count, p_starts_on, p_ends_on, p_staked_coins, 'active')
    returning * into v_goal;

  -- ref_id can only be set now that the row exists; keeps the debit traceable.
  update coin_ledger set ref_id = v_goal.id
    where user_id = auth.uid() and kind = 'pledge' and ref_id is null;

  return jsonb_build_object(
    'id', v_goal.id,
    'staked', p_staked_coins,
    'balance', (select coalesce(sum(delta), 0) from coin_ledger where user_id = auth.uid())
  );
end;
$$;

-- Banks every checkpoint the user has EARNED but not yet been paid for.
-- Deliberately user-invoked (a "Bank" button) rather than automatic: the whole
-- complaint that prompted this feature was that goals were passive, so the
-- player taking the action IS the fix.
create or replace function public.fn_bank_goal_checkpoint(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_goal      goals;
  v_progress  int;
  v_earned    int := 0;
  v_payout    int;
  v_bonus     int := 0;
  v_completed boolean := false;
  i           int;
begin
  perform 1 from profiles where id = auth.uid() for update;

  -- for update: without it two rapid taps both see the same
  -- checkpoints_banked and both pay out.
  select * into v_goal from goals where id = p_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'pledge not found';
  end if;
  if v_goal.state <> 'active' then
    raise exception 'pledge already settled';
  end if;

  -- Server-side recount; never trust a client-supplied progress.
  select count(*)::int into v_progress from completions
    where user_id = auth.uid()
      and trackable_id = v_goal.trackable_id
      and completed_on >= v_goal.starts_on
      and completed_on <= v_goal.ends_on;

  for i in 1..goal_checkpoint_count() loop
    if v_progress >= goal_checkpoint_threshold(v_goal.target_count, i) then
      v_earned := i;
    end if;
  end loop;

  if v_earned <= v_goal.checkpoints_banked then
    raise exception 'no checkpoint reached yet';
  end if;

  v_payout := goal_checkpoint_payout_total(v_goal.staked_coins, v_earned)
            - goal_checkpoint_payout_total(v_goal.staked_coins, v_goal.checkpoints_banked);

  if v_payout > 0 then
    insert into coin_ledger (user_id, delta, kind, ref_id)
      values (auth.uid(), v_payout, 'pledge_return', v_goal.id);
  end if;

  v_completed := v_earned >= goal_checkpoint_count();

  if v_completed then
    v_bonus := goal_completion_bonus(v_goal.staked_coins);
    if v_bonus > 0 then
      insert into coin_ledger (user_id, delta, kind, ref_id)
        values (auth.uid(), v_bonus, 'pledge_bonus', v_goal.id);
    end if;
    -- The title is gated on a real stake, so a legacy/zero-stake goal can't
    -- mint it for free.
    if v_goal.staked_coins >= goal_stake_min() then
      insert into title_grants (user_id, title_id)
        values (auth.uid(), 'marathoner')
        on conflict (user_id, title_id) do nothing;
    end if;
  end if;

  update goals set
    checkpoints_banked = v_earned,
    state = case when v_completed then 'kept' else 'active' end,
    settled_at = case when v_completed then now() else null end
    where id = v_goal.id;

  return jsonb_build_object(
    'banked', v_earned,
    'payout', v_payout,
    'bonus', v_bonus,
    'kept', v_completed,
    'progress', v_progress,
    'balance', (select coalesce(sum(delta), 0) from coin_ledger where user_id = auth.uid())
  );
end;
$$;

-- Called lazily when a pledge whose window has passed is viewed.
--
-- CRITICAL: this banks every EARNED checkpoint before forfeiting. Otherwise a
-- user who hit 20/20 but never tapped Bank would lose the entire stake at
-- midnight — us taking money they demonstrably earned. Only the genuinely
-- unearned remainder is forfeited, which is also why "forfeit" needs no debit:
-- the stake left the balance at creation and simply never comes back.
create or replace function public.fn_settle_goal(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_goal     goals;
  v_progress int;
  v_earned   int := 0;
  v_payout   int := 0;
  v_bonus    int := 0;
  v_kept     boolean := false;
  i          int;
begin
  perform 1 from profiles where id = auth.uid() for update;

  select * into v_goal from goals where id = p_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'pledge not found';
  end if;
  if v_goal.state <> 'active' then
    -- Idempotent: settling twice is a no-op, not an error, because this is
    -- called opportunistically on view and may race with itself.
    return jsonb_build_object('state', v_goal.state, 'payout', 0, 'bonus', 0, 'alreadySettled', true);
  end if;
  if current_app_date() <= v_goal.ends_on then
    raise exception 'pledge window has not ended';
  end if;

  select count(*)::int into v_progress from completions
    where user_id = auth.uid()
      and trackable_id = v_goal.trackable_id
      and completed_on >= v_goal.starts_on
      and completed_on <= v_goal.ends_on;

  for i in 1..goal_checkpoint_count() loop
    if v_progress >= goal_checkpoint_threshold(v_goal.target_count, i) then
      v_earned := i;
    end if;
  end loop;

  v_payout := goal_checkpoint_payout_total(v_goal.staked_coins, v_earned)
            - goal_checkpoint_payout_total(v_goal.staked_coins, v_goal.checkpoints_banked);
  if v_payout > 0 then
    insert into coin_ledger (user_id, delta, kind, ref_id)
      values (auth.uid(), v_payout, 'pledge_return', v_goal.id);
  end if;

  v_kept := v_earned >= goal_checkpoint_count();
  if v_kept then
    v_bonus := goal_completion_bonus(v_goal.staked_coins);
    if v_bonus > 0 then
      insert into coin_ledger (user_id, delta, kind, ref_id)
        values (auth.uid(), v_bonus, 'pledge_bonus', v_goal.id);
    end if;
    if v_goal.staked_coins >= goal_stake_min() then
      insert into title_grants (user_id, title_id)
        values (auth.uid(), 'marathoner')
        on conflict (user_id, title_id) do nothing;
    end if;
  else
    -- Zero-delta audit row: the coins are already gone, but this makes the
    -- original 'pledge' debit explicable from the ledger alone.
    insert into coin_ledger (user_id, delta, kind, ref_id)
      values (auth.uid(), 0, 'pledge_forfeit', v_goal.id);
  end if;

  update goals set
    checkpoints_banked = greatest(v_earned, v_goal.checkpoints_banked),
    state = case when v_kept then 'kept' else 'forfeited' end,
    settled_at = now()
    where id = v_goal.id;

  return jsonb_build_object(
    'state', case when v_kept then 'kept' else 'forfeited' end,
    'payout', v_payout,
    'bonus', v_bonus,
    'forfeited', greatest(v_goal.staked_coins - goal_checkpoint_payout_total(v_goal.staked_coins, greatest(v_earned, v_goal.checkpoints_banked)), 0),
    'balance', (select coalesce(sum(delta), 0) from coin_ledger where user_id = auth.uid())
  );
end;
$$;

-- Explicit give-up, mid-window. Replaces the old deleteGoal, which would be
-- refund-by-abandonment now that a stake exists. Banks what was genuinely
-- earned (same fairness rule as settle) and forfeits only the rest.
create or replace function public.fn_abandon_pledge(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_goal     goals;
  v_progress int;
  v_earned   int := 0;
  v_payout   int := 0;
  i          int;
begin
  perform 1 from profiles where id = auth.uid() for update;

  select * into v_goal from goals where id = p_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'pledge not found';
  end if;
  if v_goal.state <> 'active' then
    raise exception 'pledge already settled';
  end if;

  select count(*)::int into v_progress from completions
    where user_id = auth.uid()
      and trackable_id = v_goal.trackable_id
      and completed_on >= v_goal.starts_on
      and completed_on <= v_goal.ends_on;

  for i in 1..goal_checkpoint_count() loop
    if v_progress >= goal_checkpoint_threshold(v_goal.target_count, i) then
      v_earned := i;
    end if;
  end loop;

  v_payout := goal_checkpoint_payout_total(v_goal.staked_coins, v_earned)
            - goal_checkpoint_payout_total(v_goal.staked_coins, v_goal.checkpoints_banked);
  if v_payout > 0 then
    insert into coin_ledger (user_id, delta, kind, ref_id)
      values (auth.uid(), v_payout, 'pledge_return', v_goal.id);
  end if;

  insert into coin_ledger (user_id, delta, kind, ref_id)
    values (auth.uid(), 0, 'pledge_forfeit', v_goal.id);

  update goals set
    checkpoints_banked = greatest(v_earned, v_goal.checkpoints_banked),
    state = 'forfeited',
    settled_at = now()
    where id = v_goal.id;

  return jsonb_build_object(
    'payout', v_payout,
    'forfeited', greatest(v_goal.staked_coins - goal_checkpoint_payout_total(v_goal.staked_coins, greatest(v_earned, v_goal.checkpoints_banked)), 0),
    'balance', (select coalesce(sum(delta), 0) from coin_ledger where user_id = auth.uid())
  );
end;
$$;

grant execute on function public.fn_complete_trackable(uuid) to authenticated;

-- Review batch 3: one call for the coin balance, the XP total and freeze
-- tokens. The phone used to sum ledger rows and completions itself, and both
-- stopped silently at PostgREST's 1,000-row cap. Security invoker: RLS scopes
-- every read to the caller.
create or replace function public.fn_wallet()
returns jsonb
language sql
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object(
    'coins', (select coalesce(sum(delta), 0) from coin_ledger where user_id = auth.uid()),
    'total_xp', (select coalesce(sum(xp_earned), 0) from completions where user_id = auth.uid()),
    'freeze_tokens', coalesce((select balance from freeze_tokens where user_id = auth.uid()), 0)
  );
$$;
revoke execute on function public.fn_wallet() from public, anon;
grant execute on function public.fn_wallet() to authenticated;
grant execute on function public.fn_undo_completion(uuid) to authenticated;
grant execute on function public.fn_redeem_reward(uuid) to authenticated;
grant execute on function public.fn_join_group(text) to authenticated;
grant execute on function public.fn_contribute_to_reward(uuid, int) to authenticated;
grant execute on function public.fn_group_activity(uuid, date) to authenticated;
grant execute on function public.fn_claim_quest(text) to authenticated;
grant execute on function public.fn_create_pledge(uuid, int, date, date, int) to authenticated;
grant execute on function public.fn_bank_goal_checkpoint(uuid) to authenticated;
grant execute on function public.fn_settle_goal(uuid) to authenticated;
grant execute on function public.fn_abandon_pledge(uuid) to authenticated;

-- =========================================================================
-- Money — P1a: forwarder credentials (PLAN-money.md §6).
--
-- A forwarder (MacroDroid on a phone, the Gmail Apps Script) authenticates
-- to the ingest Edge Function with a long random token. Only its SHA-256 is
-- stored, so a database leak does not leak working tokens; the plaintext is
-- returned exactly once, at issue time. Tokens use only built-ins
-- (gen_random_uuid, sha256), so no extension is needed.
-- =========================================================================

create or replace function public.fn_issue_ingest_token(p_label text)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_label  text := trim(coalesce(p_label, ''));
  v_active int;
  v_token  text;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if length(v_label) = 0 or length(v_label) > 60 then
    raise exception 'label must be 1-60 characters';
  end if;

  select count(*) into v_active
    from ingest_tokens where user_id = auth.uid() and revoked_at is null;
  if v_active >= 5 then
    raise exception 'too many active ingest tokens (max 5); revoke one first';
  end if;

  -- Two v4 UUIDs = 244 random bits, as 64 hex characters.
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into ingest_tokens (user_id, label, token_hash)
  values (auth.uid(), v_label, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'));
  return v_token;
end;
$$;

create or replace function public.fn_list_ingest_tokens()
returns table (id uuid, label text, created_at timestamptz, last_used_at timestamptz, revoked_at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select t.id, t.label, t.created_at, t.last_used_at, t.revoked_at
    from ingest_tokens t
   where t.user_id = auth.uid()
   order by t.created_at desc;
$$;

create or replace function public.fn_revoke_ingest_token(p_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  update ingest_tokens set revoked_at = now()
   where id = p_id and user_id = auth.uid() and revoked_at is null;
  if not found then
    raise exception 'ingest token not found';
  end if;
end;
$$;

/**
 * Deletes raw bank text past its 30-day window, for EVERY user: unparsed
 * messages, and transactions.raw_body. Runs at the start of every ingest call
 * (whatever the token's state), and daily through pg_cron when that extension
 * is enabled (see the end of this section). Service role only.
 */
create or replace function public.fn_money_retention_sweep()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  delete from unparsed_messages where expires_at < now();
  update transactions set raw_body = null, raw_expires_at = null
   where raw_expires_at is not null and raw_expires_at < now();
end;
$$;

/**
 * Service role only — called by the ingest Edge Function once per request.
 * Runs the retention sweep first, then resolves a token hash to its owner and
 * enforces the hourly rate limit in one locked step.
 * Returns {status: 'ok', user_id} | {status: 'unknown' | 'revoked' | 'limited'}.
 */
create or replace function public.fn_ingest_touch(p_token_hash text, p_limit_per_hour int)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_tok ingest_tokens;
begin
  perform public.fn_money_retention_sweep();

  select * into v_tok from ingest_tokens where token_hash = p_token_hash for update;
  if not found then
    return jsonb_build_object('status', 'unknown');
  end if;
  if v_tok.revoked_at is not null then
    return jsonb_build_object('status', 'revoked');
  end if;

  if v_tok.window_start is null or v_tok.window_start < now() - interval '1 hour' then
    update ingest_tokens set window_start = now(), window_count = 1, last_used_at = now() where id = v_tok.id;
  elsif v_tok.window_count >= p_limit_per_hour then
    return jsonb_build_object('status', 'limited');
  else
    update ingest_tokens set window_count = window_count + 1, last_used_at = now() where id = v_tok.id;
  end if;

  return jsonb_build_object('status', 'ok', 'user_id', v_tok.user_id);
end;
$$;

-- Closed to every client role (review batch 1): tokens are issued and revoked
-- from the Mac with `npm run money:token`, which writes the table directly. A
-- signed-in stranger could otherwise mint forwarder tokens for themselves.
revoke execute on function public.fn_issue_ingest_token(text) from public, anon, authenticated;
revoke execute on function public.fn_list_ingest_tokens() from public, anon, authenticated;
revoke execute on function public.fn_revoke_ingest_token(uuid) from public, anon, authenticated;
-- Postgres grants EXECUTE to PUBLIC by default and Supabase adds anon and
-- authenticated through default privileges, so this one is closed explicitly.
revoke execute on function public.fn_ingest_touch(text, int) from public, anon, authenticated;
grant execute on function public.fn_ingest_touch(text, int) to service_role;
revoke execute on function public.fn_money_retention_sweep() from public, anon, authenticated;
grant execute on function public.fn_money_retention_sweep() to service_role;

-- Daily sweep, so raw text expires even when nothing is being forwarded.
-- Only if pg_cron is enabled (Supabase dashboard -> Database -> Extensions);
-- without it, the per-request sweep above still runs. cron.schedule replaces
-- a job of the same name, so re-applying this file is safe.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('money-retention-sweep', '17 3 * * *', 'select public.fn_money_retention_sweep()');
  end if;
end;
$$;

-- =========================================================================
-- Money — P1b: sorting the inbox (PLAN-money-p1b.md §5).
--
-- transactions stays SELECT-only for clients; these are the only write paths.
-- Each checks auth.uid() explicitly (security definer bypasses RLS), locks
-- the payment it was given, and with p_remember upserts the payee rule and
-- applies it to the rest of the owner's inbox for that payee. They return
-- every id they changed and every rule key they created, so undo puts back
-- exactly those payments and deletes only rules the filing made. Payments
-- match by any shared identity key (match_keys), so one sort covers a shop's
-- card and account payments, its other QR codes, and its SMS name.
-- =========================================================================
-- A payment's identity keys: match_keys (most specific first), or just its
-- payee_key for rows stored before match_keys existed.
--
-- Rule scope (PLAN-income.md) follows the payment's direction. Filing money
-- coming in (into income, as a refund, or as a transfer) writes 'credit'
-- rules, and its bulk filing touches only credits. Filing money going out
-- writes 'any' rules, and its bulk filing skips inbox credits that a 'credit'
-- rule already claims. So "Money back" from a friend never moves the rule for
-- paying them, and the reverse. Income categories take credits only.
--
-- rules_created lists a credit rule's key as 'credit|<key>'. Undo gets the
-- list back unchanged, so even an older app's two-argument undo deletes the
-- right scope. No real key starts with 'credit|'.
create or replace function public.fn_file_transaction(p_id uuid, p_category_id uuid, p_remember boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_keys    text[];
  v_dir     text;
  v_kind    text;
  v_scope   text;
  v_ids     uuid[];
  v_more    uuid[];
  v_created text[] := '{}';
  v_new     boolean;
  k         text;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select coalesce(nullif(match_keys, '{}'), case when payee_key <> '' then array[payee_key] else '{}'::text[] end), direction
    into v_keys, v_dir from transactions where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'transaction not found'; end if;
  select kind into v_kind from categories where id = p_category_id and user_id = v_uid and kind <> 'transfer';
  if not found then raise exception 'category not found'; end if;
  if v_kind = 'income' and v_dir <> 'credit' then
    raise exception 'income categories are for money coming in';
  end if;
  v_scope := case when v_dir = 'credit' then 'credit' else 'any' end;

  update transactions set status = 'confirmed', category_id = p_category_id, filed_by = 'hand', filed_at = now()
    where id = p_id;
  v_ids := array[p_id];

  if p_remember and cardinality(v_keys) > 0 then
    foreach k in array v_keys loop
      insert into payee_rules (user_id, match_key, category_id, is_transfer, applies_to)
        values (v_uid, k, p_category_id, false, v_scope)
        on conflict (user_id, match_key, applies_to) do update set category_id = excluded.category_id, is_transfer = false
        returning (xmax = 0) into v_new; -- true when inserted, false when an existing rule moved
      if v_new then v_created := v_created || (case when v_scope = 'credit' then 'credit|' || k else k end); end if;
    end loop;
    with filed as (
      update transactions t set status = 'confirmed', category_id = p_category_id, filed_by = 'rule', filed_at = now()
        where t.user_id = v_uid and t.status = 'inbox' and t.id <> p_id
          and (t.match_keys && v_keys or t.payee_key = any(v_keys))
          and (v_scope = 'any' or t.direction = 'credit')
          and (v_scope = 'credit' or not (t.direction = 'credit' and exists (
                select 1 from payee_rules r where r.user_id = v_uid and r.applies_to = 'credit'
                  and (r.match_key = any(t.match_keys) or r.match_key = t.payee_key))))
        returning t.id
    )
    select coalesce(array_agg(id), '{}') into v_more from filed;
    v_ids := v_ids || v_more;
    return jsonb_build_object('filed_ids', to_jsonb(v_ids), 'rule', true, 'rules_created', to_jsonb(v_created));
  end if;
  return jsonb_build_object('filed_ids', to_jsonb(v_ids), 'rule', false, 'rules_created', '[]'::jsonb);
end;
$$;

create or replace function public.fn_mark_transfer(p_id uuid, p_remember boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_keys    text[];
  v_dir     text;
  v_scope   text;
  v_ids     uuid[];
  v_more    uuid[];
  v_created text[] := '{}';
  v_new     boolean;
  k         text;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select coalesce(nullif(match_keys, '{}'), case when payee_key <> '' then array[payee_key] else '{}'::text[] end), direction
    into v_keys, v_dir from transactions where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'transaction not found'; end if;
  v_scope := case when v_dir = 'credit' then 'credit' else 'any' end;

  update transactions set status = 'transfer', category_id = null, filed_by = 'hand', filed_at = now()
    where id = p_id;
  v_ids := array[p_id];

  if p_remember and cardinality(v_keys) > 0 then
    foreach k in array v_keys loop
      insert into payee_rules (user_id, match_key, category_id, is_transfer, applies_to)
        values (v_uid, k, null, true, v_scope)
        on conflict (user_id, match_key, applies_to) do update set category_id = null, is_transfer = true
        returning (xmax = 0) into v_new;
      if v_new then v_created := v_created || (case when v_scope = 'credit' then 'credit|' || k else k end); end if;
    end loop;
    with filed as (
      update transactions t set status = 'transfer', category_id = null, filed_by = 'rule', filed_at = now()
        where t.user_id = v_uid and t.status = 'inbox' and t.id <> p_id
          and (t.match_keys && v_keys or t.payee_key = any(v_keys))
          and (v_scope = 'any' or t.direction = 'credit')
          and (v_scope = 'credit' or not (t.direction = 'credit' and exists (
                select 1 from payee_rules r where r.user_id = v_uid and r.applies_to = 'credit'
                  and (r.match_key = any(t.match_keys) or r.match_key = t.payee_key))))
        returning t.id
    )
    select coalesce(array_agg(id), '{}') into v_more from filed;
    v_ids := v_ids || v_more;
    return jsonb_build_object('filed_ids', to_jsonb(v_ids), 'rule', true, 'rules_created', to_jsonb(v_created));
  end if;
  return jsonb_build_object('filed_ids', to_jsonb(v_ids), 'rule', false, 'rules_created', '[]'::jsonb);
end;
$$;

-- Undo: puts the owner's given payments back in the inbox and drops the
-- rules the filing created: a bare key is an 'any' rule, 'credit|<key>' a
-- credit rule. Other people's ids and rules are untouched.
drop function if exists public.fn_unfile_transactions(uuid[], text);
drop function if exists public.fn_unfile_transactions(uuid[], text[], text);
create or replace function public.fn_unfile_transactions(p_ids uuid[], p_rule_keys text[])
returns int
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_n   int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  update transactions set status = 'inbox', category_id = null, filed_by = null, filed_at = null
    where user_id = v_uid and id = any(p_ids);
  get diagnostics v_n = row_count;
  if cardinality(p_rule_keys) > 0 then
    delete from payee_rules
      where user_id = v_uid
        and ((applies_to = 'any' and match_key = any(p_rule_keys))
          or (applies_to = 'credit' and 'credit|' || match_key = any(p_rule_keys)));
  end if;
  return v_n;
end;
$$;

revoke execute on function public.fn_file_transaction(uuid, uuid, boolean) from public, anon;
revoke execute on function public.fn_mark_transfer(uuid, boolean) from public, anon;
revoke execute on function public.fn_unfile_transactions(uuid[], text[]) from public, anon;
grant execute on function public.fn_file_transaction(uuid, uuid, boolean) to authenticated;
grant execute on function public.fn_mark_transfer(uuid, boolean) to authenticated;
grant execute on function public.fn_unfile_transactions(uuid[], text[]) to authenticated;

-- =========================================================================
-- Money — payment detail and editing (PLAN-money-insights.md §3–4)
-- =========================================================================
-- All security definer with an explicit owner check, like the sorting
-- functions: the transactions table stays read-only for the app. Bank-captured
-- amounts and dates are never editable; only cash payments ('manual') are.

-- Every other payment of the owner's that shares an identity key with this
-- one (rows without keys fall back to payee_key): count, total, last date,
-- and the newest p_limit of them.
create or replace function public.fn_payee_history(p_id uuid, p_limit int)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_keys text[];
  v_out  jsonb;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select coalesce(nullif(match_keys, '{}'), case when payee_key <> '' then array[payee_key] else '{}'::text[] end)
    into v_keys from transactions where id = p_id and user_id = v_uid;
  if not found then raise exception 'transaction not found'; end if;

  with same as (
    select id, occurred_on, amount_paise, direction, status, category_id
      from transactions
     where user_id = v_uid and id <> p_id and cardinality(v_keys) > 0
       and (match_keys && v_keys or payee_key = any(v_keys))
  )
  select jsonb_build_object(
    'payments', (select count(*) from same),
    'total_paise', (select coalesce(sum(case when direction = 'debit' then amount_paise else -amount_paise end), 0) from same),
    'last_on', (select max(occurred_on)::text from same),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'occurred_on', occurred_on::text, 'amount_paise', amount_paise,
                                          'direction', direction, 'status', status, 'category_id', category_id)
                       order by occurred_on desc, id)
        from (select * from same order by occurred_on desc, id limit greatest(least(p_limit, 50), 0)) r
    ), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;

-- A note on any of the owner's payments. Blank clears it; 280 characters at most.
create or replace function public.fn_set_transaction_note(p_id uuid, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if char_length(v_note) > 280 then raise exception 'note is longer than 280 characters'; end if;
  update transactions set note = v_note where id = p_id and user_id = v_uid;
  if not found then raise exception 'transaction not found'; end if;
end;
$$;

-- "Not spending": a refund, a duplicate, money that was never really spent.
-- Returns what the payment was before, so the app can undo exactly.
create or replace function public.fn_ignore_transaction(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_prev transactions%rowtype;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select * into v_prev from transactions where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'transaction not found'; end if;
  update transactions set status = 'ignored', category_id = null, filed_by = 'hand', filed_at = now() where id = p_id;
  return jsonb_build_object('prev_status', v_prev.status, 'prev_category_id', v_prev.category_id);
end;
$$;

-- Shared checks for cash payments. Raises on bad input; returns nothing.
create or replace function public.fn_check_manual_input(
  p_uid uuid, p_direction text, p_amount_paise bigint, p_occurred_on date, p_payee text,
  p_category_id uuid, p_note text, p_match_keys text[]
)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_kind text;
begin
  if p_direction not in ('debit', 'credit') then raise exception 'direction must be debit or credit'; end if;
  if p_amount_paise is null or p_amount_paise < 1 or p_amount_paise > 1000000000 then
    raise exception 'amount must be between 0.01 and 1,00,00,000 rupees';
  end if;
  -- IST "today" plus a day of slack for a phone set slightly ahead.
  if p_occurred_on is null or p_occurred_on < date '2020-01-01'
     or p_occurred_on > (now() at time zone 'Asia/Kolkata')::date + 1 then
    raise exception 'date is outside the allowed range';
  end if;
  if char_length(btrim(coalesce(p_payee, ''))) not between 1 and 80 then
    raise exception 'payee must be 1 to 80 characters';
  end if;
  if char_length(coalesce(p_note, '')) > 280 then raise exception 'note is longer than 280 characters'; end if;
  if cardinality(coalesce(p_match_keys, '{}')) > 5
     or exists (select 1 from unnest(coalesce(p_match_keys, '{}')) k where char_length(k) not between 1 and 120) then
    raise exception 'too many or malformed payee keys';
  end if;
  if p_category_id is not null then
    select kind into v_kind from categories where id = p_category_id and user_id = p_uid and kind <> 'transfer';
    if not found then raise exception 'category not found'; end if;
    if v_kind = 'income' and p_direction <> 'credit' then
      raise exception 'income categories are for money coming in';
    end if;
  end if;
end;
$$;

create or replace function public.fn_add_manual_transaction(
  p_direction text, p_amount_paise bigint, p_occurred_on date, p_payee text,
  p_category_id uuid, p_note text, p_match_keys text[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_keys text[] := coalesce(p_match_keys, '{}');
  v_id   uuid;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  perform fn_check_manual_input(v_uid, p_direction, p_amount_paise, p_occurred_on, p_payee, p_category_id, p_note, v_keys);
  insert into transactions (user_id, direction, amount_paise, occurred_on, date_approx, instrument, last4, channel,
    payee_raw, payee_key, match_keys, category_id, status, filed_by, filed_at, visibility, source, ref, note, received_at)
  values (v_uid, p_direction, p_amount_paise, p_occurred_on, false, 'cash', null, 'manual',
    btrim(p_payee), coalesce(v_keys[1], 'name:' || lower(btrim(p_payee))), v_keys, p_category_id,
    case when p_category_id is null then 'inbox' else 'confirmed' end,
    case when p_category_id is null then null else 'hand' end,
    case when p_category_id is null then null else now() end,
    'private', 'manual', 'manual:' || gen_random_uuid(), nullif(btrim(coalesce(p_note, '')), ''), now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.fn_update_manual_transaction(
  p_id uuid, p_direction text, p_amount_paise bigint, p_occurred_on date, p_payee text,
  p_category_id uuid, p_note text, p_match_keys text[]
)
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_keys text[] := coalesce(p_match_keys, '{}');
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  perform 1 from transactions where id = p_id and user_id = v_uid and source = 'manual' for update;
  if not found then raise exception 'cash payment not found'; end if;
  perform fn_check_manual_input(v_uid, p_direction, p_amount_paise, p_occurred_on, p_payee, p_category_id, p_note, v_keys);
  update transactions set
    direction = p_direction, amount_paise = p_amount_paise, occurred_on = p_occurred_on,
    payee_raw = btrim(p_payee), payee_key = coalesce(v_keys[1], 'name:' || lower(btrim(p_payee))), match_keys = v_keys,
    category_id = p_category_id,
    status = case when p_category_id is null then 'inbox' else 'confirmed' end,
    filed_by = case when p_category_id is null then null else 'hand' end,
    filed_at = case when p_category_id is null then null else now() end,
    note = nullif(btrim(coalesce(p_note, '')), '')
  where id = p_id;
end;
$$;

create or replace function public.fn_delete_manual_transaction(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  delete from transactions where id = p_id and user_id = v_uid and source = 'manual';
  if not found then raise exception 'cash payment not found'; end if;
end;
$$;

revoke execute on function public.fn_payee_history(uuid, int) from public, anon;
revoke execute on function public.fn_set_transaction_note(uuid, text) from public, anon;
revoke execute on function public.fn_ignore_transaction(uuid) from public, anon;
revoke execute on function public.fn_check_manual_input(uuid, text, bigint, date, text, uuid, text, text[]) from public, anon, authenticated;
revoke execute on function public.fn_add_manual_transaction(text, bigint, date, text, uuid, text, text[]) from public, anon;
revoke execute on function public.fn_update_manual_transaction(uuid, text, bigint, date, text, uuid, text, text[]) from public, anon;
revoke execute on function public.fn_delete_manual_transaction(uuid) from public, anon;
grant execute on function public.fn_payee_history(uuid, int) to authenticated;
grant execute on function public.fn_set_transaction_note(uuid, text) to authenticated;
grant execute on function public.fn_ignore_transaction(uuid) to authenticated;
grant execute on function public.fn_add_manual_transaction(text, bigint, date, text, uuid, text, text[]) to authenticated;
grant execute on function public.fn_update_manual_transaction(uuid, text, bigint, date, text, uuid, text, text[]) to authenticated;
grant execute on function public.fn_delete_manual_transaction(uuid) to authenticated;

-- =========================================================================
-- Money — goals (PLAN-goals.md)
-- =========================================================================
-- Spending follows the app's insights.classify exactly (tested against it):
-- transfers and "not spending" never count; an unsorted debit counts toward an
-- all-spending budget only; a debit filed in an expense or fixed category
-- counts, and a credit filed there is a refund that subtracts. Money days are
-- IST calendar days, like transactions.occurred_on.

-- p_instrument 'card' keeps only card payments (a card budget, PLAN-card-budget.md):
-- any category, unsorted ones included, since a card budget has no category.
-- Internal: not callable by any client role.
drop function if exists public.fn_budget_spend(uuid, uuid, date, date);
create or replace function public.fn_budget_spend(p_uid uuid, p_category uuid, p_instrument text, p_from date, p_to date)
returns bigint
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(sum(
    case
      when t.status in ('transfer', 'ignored') then 0
      when t.status = 'inbox' then case when t.direction = 'debit' and p_category is null then t.amount_paise else 0 end
      when t.status = 'confirmed' and c.kind in ('expense', 'fixed') and (p_category is null or t.category_id = p_category)
        then case when t.direction = 'debit' then t.amount_paise else -t.amount_paise end
      else 0
    end
  ), 0)::bigint
  from transactions t
  left join categories c on c.id = t.category_id
  where t.user_id = p_uid and t.occurred_on between p_from and p_to
    and (p_instrument is null or t.instrument = p_instrument);
$$;

create or replace function public.money_today()
returns date
language sql
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

-- The caller's budgets with what each has spent in the month of p_month.
create or replace function public.fn_budget_status(p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_start date := date_trunc('month', p_month)::date;
  v_end   date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id, 'name', b.name, 'category_id', b.category_id, 'instrument', b.instrument, 'amount_paise', b.amount_paise,
      'spent_paise', fn_budget_spend(v_uid, b.category_id, b.instrument, v_start, v_end)
    ) order by (b.category_id is not null or b.instrument is not null), b.name)
    from budgets b where b.user_id = v_uid and b.group_id is null
  ), '[]'::jsonb);
end;
$$;

-- Stake coins on keeping a budget for a month: this month until the 7th (IST),
-- or next month any time. The amount and category are copied, so editing the
-- budget later can't move the target. One pledge per month in all.
create or replace function public.fn_create_budget_pledge(p_budget_id uuid, p_month date, p_stake int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_today   date := money_today();
  v_this    date := date_trunc('month', money_today())::date;
  v_budget  budgets;
  v_balance int;
  v_id      uuid;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  perform 1 from profiles where id = v_uid for update;
  select * into v_budget from budgets where id = p_budget_id and user_id = v_uid and group_id is null;
  if not found then raise exception 'budget not found'; end if;
  -- A pledge copies a category; carrying a card budget's instrument through pledges is later work.
  if v_budget.instrument is not null then raise exception 'a pledge on a card budget is not available yet'; end if;
  if p_month is distinct from (v_this + interval '1 month')::date
     and not (p_month = v_this and extract(day from v_today) <= budget_pledge_last_start_day()) then
    raise exception 'a pledge can start on this month until day %, or on next month', budget_pledge_last_start_day();
  end if;
  if p_stake is null or p_stake < goal_stake_min() or p_stake > budget_pledge_stake_max() then
    raise exception 'stake must be between % and % coins', goal_stake_min(), budget_pledge_stake_max();
  end if;
  if exists (select 1 from budget_pledges where user_id = v_uid and month = p_month) then
    raise exception 'you already have a pledge for that month';
  end if;
  select coalesce(sum(delta), 0) into v_balance from coin_ledger where user_id = v_uid;
  if v_balance < p_stake then raise exception 'insufficient coins'; end if;

  insert into budget_pledges (user_id, budget_id, category_id, amount_paise, month, staked_coins)
    values (v_uid, v_budget.id, v_budget.category_id, v_budget.amount_paise, p_month, p_stake)
    returning id into v_id;
  insert into coin_ledger (user_id, delta, kind, ref_id) values (v_uid, -p_stake, 'pledge', v_id);
  return jsonb_build_object('id', v_id, 'balance', (select coalesce(sum(delta), 0) from coin_ledger where user_id = v_uid));
end;
$$;

-- Banks every checkpoint earned so far and, once the month is over, settles.
-- Safe to call on every view: it pays only the difference from what is banked,
-- and never takes back a checkpoint already paid (so re-sorting a payment
-- after a checkpoint can't claw it back, PLAN-goals.md §5).
--   Checkpoint i (day d of BUDGET_CHECKPOINT_DAYS) is earned once day d is
--   over, if spending from the 1st through day d is at most amount × d ÷ days.
--   After the month: kept (spent ≤ amount) pays the whole stake plus the bonus;
--   otherwise the unbanked rest is forfeited.
create or replace function public.fn_settle_budget_pledge(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_today   date := money_today();
  v_p       budget_pledges;
  v_end     date;
  v_days    int;
  v_day     int;
  v_cp      date;
  v_spent   bigint;
  v_earned  int := 0;
  v_payout  int := 0;
  v_bonus   int := 0;
  v_over    boolean;
  v_kept    boolean := false;
  v_checks  jsonb := '[]'::jsonb;
  i         int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  perform 1 from profiles where id = v_uid for update;
  select * into v_p from budget_pledges where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'pledge not found'; end if;
  v_end  := (v_p.month + interval '1 month' - interval '1 day')::date;
  v_days := extract(day from v_end)::int;
  v_over := v_today > v_end;

  for i in 1..budget_checkpoint_count() loop
    v_day := budget_checkpoint_day(i);
    v_cp  := v_p.month + (v_day - 1);
    if v_today > v_cp then
      v_spent := fn_budget_spend(v_uid, v_p.category_id, null, v_p.month, v_cp);
      -- spent <= amount × day ÷ days, in integers.
      if v_spent * v_days <= v_p.amount_paise * v_day then v_earned := v_earned + 1; end if;
      v_checks := v_checks || jsonb_build_object('day', v_day, 'on_pace', v_spent * v_days <= v_p.amount_paise * v_day);
    else
      v_checks := v_checks || jsonb_build_object('day', v_day, 'on_pace', null);
    end if;
  end loop;

  v_spent := fn_budget_spend(v_uid, v_p.category_id, null, v_p.month, least(v_today, v_end));
  if v_p.state <> 'active' then
    return jsonb_build_object('state', v_p.state, 'banked', v_p.checkpoints_banked, 'payout', 0, 'bonus', 0,
      'spent_paise', v_spent, 'checkpoints', v_checks, 'alreadySettled', true);
  end if;

  if v_over then
    v_kept := fn_budget_spend(v_uid, v_p.category_id, null, v_p.month, v_end) <= v_p.amount_paise;
    if v_kept then v_earned := goal_checkpoint_count(); end if;
  end if;
  v_earned := greatest(v_earned, v_p.checkpoints_banked);

  v_payout := goal_checkpoint_payout_total(v_p.staked_coins, v_earned)
            - goal_checkpoint_payout_total(v_p.staked_coins, v_p.checkpoints_banked);
  if v_payout > 0 then
    insert into coin_ledger (user_id, delta, kind, ref_id) values (v_uid, v_payout, 'pledge_return', v_p.id);
  end if;
  if v_kept then
    v_bonus := goal_completion_bonus(v_p.staked_coins);
    if v_bonus > 0 then
      insert into coin_ledger (user_id, delta, kind, ref_id) values (v_uid, v_bonus, 'pledge_bonus', v_p.id);
    end if;
  elsif v_over then
    -- Zero-delta audit row, as fn_settle_goal writes: the stake left at creation.
    insert into coin_ledger (user_id, delta, kind, ref_id) values (v_uid, 0, 'pledge_forfeit', v_p.id);
  end if;

  update budget_pledges set
    checkpoints_banked = v_earned,
    state = case when not v_over then 'active' when v_kept then 'kept' else 'forfeited' end,
    settled_at = case when v_over then now() else null end
  where id = v_p.id;

  return jsonb_build_object(
    'state', case when not v_over then 'active' when v_kept then 'kept' else 'forfeited' end,
    'banked', v_earned, 'payout', v_payout, 'bonus', v_bonus, 'spent_paise', v_spent, 'checkpoints', v_checks,
    'balance', (select coalesce(sum(delta), 0) from coin_ledger where user_id = v_uid)
  );
end;
$$;

-- A savings goal's progress, recomputed: contributions plus payments filed in
-- its saving categories from starts_on (debits add, credits subtract). Grants
-- every milestone title the progress has reached; granting is idempotent.
create or replace function public.fn_check_savings_goal(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid      uuid := auth.uid();
  v_goal     savings_goals;
  v_payments bigint;
  v_contrib  bigint;
  v_saved    bigint;
  v_new      text[] := '{}';
  v_title    text;
  i          int;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  select * into v_goal from savings_goals where id = p_id and user_id = v_uid;
  if not found then raise exception 'savings goal not found'; end if;

  select coalesce(sum(case when t.direction = 'debit' then t.amount_paise else -t.amount_paise end), 0)
    into v_payments
    from transactions t
   where t.user_id = v_uid and t.status = 'confirmed' and t.category_id = any(v_goal.category_ids)
     and t.occurred_on >= v_goal.starts_on;
  select coalesce(sum(amount_paise), 0) into v_contrib from savings_contributions where goal_id = v_goal.id and user_id = v_uid;
  v_saved := v_payments + v_contrib;

  for i in 1..savings_milestone_count() loop
    if v_saved * 100 >= v_goal.target_paise * savings_milestone_pct(i) then
      insert into title_grants (user_id, title_id) values (v_uid, savings_milestone_title(i))
        on conflict (user_id, title_id) do nothing
        returning title_id into v_title;
      if v_title is not null then v_new := v_new || v_title; v_title := null; end if;
    end if;
  end loop;

  return jsonb_build_object('saved_paise', v_saved, 'from_payments', v_payments, 'from_contributions', v_contrib,
                            'titles_granted', to_jsonb(v_new));
end;
$$;

-- Records today (the quest calendar's day) as an inbox-clear day, if the
-- caller's money inbox is empty right now. Counted by the "Sort the loot" quest.
create or replace function public.fn_mark_inbox_clear()
returns boolean
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if exists (select 1 from transactions where user_id = v_uid and status = 'inbox') then return false; end if;
  insert into money_inbox_clears (user_id, day) values (v_uid, current_app_date()) on conflict (user_id, day) do nothing;
  return true;
end;
$$;

revoke execute on function public.fn_budget_spend(uuid, uuid, text, date, date) from public, anon, authenticated;
revoke execute on function public.fn_budget_status(date) from public, anon;
revoke execute on function public.fn_create_budget_pledge(uuid, date, int) from public, anon;
revoke execute on function public.fn_settle_budget_pledge(uuid) from public, anon;
revoke execute on function public.fn_check_savings_goal(uuid) from public, anon;
revoke execute on function public.fn_mark_inbox_clear() from public, anon;
grant execute on function public.fn_budget_status(date) to authenticated;
grant execute on function public.fn_create_budget_pledge(uuid, date, int) to authenticated;
grant execute on function public.fn_settle_budget_pledge(uuid) to authenticated;
grant execute on function public.fn_check_savings_goal(uuid) to authenticated;
grant execute on function public.fn_mark_inbox_clear() to authenticated;

-- =========================================================================
-- Recipes — R1: daily call cap (PLAN-recipes.md §7).
--
-- Counts one model call for p_user on today's IST date and says whether it
-- is allowed. The increment and the limit check are one statement, so two
-- concurrent calls cannot both take the last slot. Rows older than a week are
-- cleared as it goes. Service role only: the Edge Function calls it after it
-- has resolved the caller from their JWT.
-- =========================================================================
create or replace function public.fn_recipe_take_call(p_user uuid, p_limit int)
returns boolean
language plpgsql
volatile
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_day   date := (now() at time zone 'Asia/Kolkata')::date;
  v_calls int;
begin
  delete from recipe_usage where day < v_day - 7;

  insert into recipe_usage as u (user_id, day, calls)
  values (p_user, v_day, 1)
  on conflict (user_id, day) do update set calls = u.calls + 1
    where u.calls < p_limit
  returning calls into v_calls;

  return v_calls is not null;
end;
$$;

revoke execute on function public.fn_recipe_take_call(uuid, int) from public, anon, authenticated;
grant execute on function public.fn_recipe_take_call(uuid, int) to service_role;

-- Review batch 6: function hardening. Postgres grants EXECUTE to PUBLIC by
-- default, and Supabase adds anon, so every fn_* here was callable with the
-- public key; each one then relied on its own auth.uid() check. Revoke it
-- from public and anon on every fn_*; the explicit grants above keep the app
-- (authenticated) and the edge functions (service_role) working. Runs on
-- every apply, so a new function can't slip through.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'fn\_%'
  loop
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end
$$;
