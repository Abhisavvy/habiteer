import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { m } from "@/features/money/ui/components/styles";
import { router } from "expo-router";
import { HardShadow } from "@/components/HardShadow";
import { BackButton } from "@/components/BackButton";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import { UndoToast } from "@/features/completions/components/UndoToast";
import { weekStart } from "@/features/gamification/dates";
import { moneyToday } from "@/features/money/ui/balance";
import { filesWith, rulesFiledSince, sortChoices } from "@/features/money/ui/derived";
import { latestFirst } from "@/features/money/ui/insights";
import type { FileResult } from "@/features/money/ui/api";
import {
  useCategoriesQuery, useCreateCategory, useFileTransaction, useInboxQuery, useMarkTransfer, useSinceQuery, useUnfile,
} from "@/features/money/ui/useMoney";
import { SortCard } from "@/features/money/ui/components/SortCard";
import { useMarkInboxClear } from "@/features/quests/useQuests";
import { SCREEN_TITLE } from "@/constants/typography";
import { PaperBackground } from "@/components/PaperBackground";
import { goBack } from "@/features/navigation/goBack";

type Toast = { key: number; label: string; ids: string[]; ruleKeys: string[] };

/**
 * Sort the loot (PLAN-money-p1b.md). One unsorted payment at a time, the
 * latest first (owner's ask, 16 Dec): one tap files it, and "Always file …
 * here" turns that tap into a rule for every payment from the same payee.
 * Tapping the payment opens its detail. The month's picture lives on the
 * Money tab.
 */
export default function SortPayments() {
  const todayStr = moneyToday();
  const monthStart = `${todayStr.slice(0, 8)}01`;
  const week = weekStart(todayStr);
  const since = week < monthStart ? week : monthStart;

  const inboxQ = useInboxQuery();
  const catsQ = useCategoriesQuery();
  const sinceQ = useSinceQuery(since);
  const fileM = useFileTransaction();
  const transferM = useMarkTransfer();
  const unfileM = useUnfile();
  const createCat = useCreateCategory();

  const [skip, setSkip] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);

  // Biggest payee first, so each "Always" tap files the most.
  const inbox = useMemo(() => latestFirst(inboxQ.data ?? []), [inboxQ.data]);
  const cats = catsQ.data ?? [];
  const recent = sinceQ.data ?? [];
  const current = inbox.length ? inbox[skip % inbox.length] : null;
  // "Sort the loot": emptying the inbox counts for today (server re-checks it).
  const markClear = useMarkInboxClear();
  const empty = inboxQ.isSuccess && inbox.length === 0;
  useEffect(() => {
    if (empty) markClear.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty]);
  const busy = fileM.isPending || transferM.isPending || createCat.isPending;

  const done = (res: FileResult, what: string) => {
    const n = res.filedIds.length;
    setToast({
      key: Date.now(),
      label: `${n === 1 ? "1 payment" : `${n} payments`} → ${what}`,
      ids: res.filedIds,
      ruleKeys: res.createdRuleKeys,
    });
  };
  const fail = (e: Error) => Alert.alert("Couldn't sort that", e.message);

  const onFile = (categoryId: string, remember: boolean, label?: string) => {
    if (!current) return;
    const name = label ?? cats.find((c) => c.id === categoryId)?.name ?? "category";
    fileM.mutate({ id: current.id, categoryId, remember }, { onSuccess: (res) => done(res, name), onError: fail });
  };
  const onTransfer = (remember: boolean) => {
    if (!current) return;
    transferM.mutate({ id: current.id, remember }, { onSuccess: (res) => done(res, "Transfer"), onError: fail });
  };
  // A category made for money coming in is an income category. `remember` is the card's "Always file" switch.
  const onNewCategory = (name: string, remember: boolean) => {
    if (!current) return;
    const kind = current.direction === "credit" ? "income" : "expense";
    createCat.mutate({ name, kind }, { onSuccess: (c) => onFile(c.id, remember, c.name), onError: fail });
  };

  const loading = inboxQ.isLoading || catsQ.isLoading;
  const rulesThisWeek = rulesFiledSince(recent, week);

  return (
    <View style={styles.root}>
      <PaperBackground id="sort-bg" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.headerRow}>
          <BackButton fallback="/money" />
          <Text style={styles.title}>Sort payments</Text>
        </View>

        {loading ? (
          <ActivityIndicator style={{ marginTop: 20 }} />
        ) : inboxQ.error || catsQ.error ? (
          <Text style={m.error}>Couldn't load the payments to sort. Go back and try again.</Text>
        ) : current ? (
          <SortCard
            key={current.id}
            txn={current}
            choices={sortChoices(current.direction, cats, recent, 4)}
            remaining={inbox.length}
            filesCount={filesWith(current, inbox)}
            busy={busy}
            onFile={onFile}
            onTransfer={onTransfer}
            onSkip={() => setSkip((s) => s + 1)}
            onNewCategory={onNewCategory}
            onOpen={() => router.push(`/money/${current.id}`)}
          />
        ) : (
          <>
            <HardShadow style={styles.allDone}>
              <Text style={styles.allDoneTitle}>All sorted ✓</Text>
              <Text style={styles.allDoneBody}>
                {rulesThisWeek > 0
                  ? `Your rules filed ${rulesThisWeek} payment${rulesThisWeek === 1 ? "" : "s"} for you this week.`
                  : "New payments land here as your bank alerts arrive."}
              </Text>
            </HardShadow>
            <HardShadow style={styles.backBtn} onPress={() => goBack("/money", router)} aria-label="Back to Money">
              <Text style={styles.backText}>See where the money went ›</Text>
            </HardShadow>
          </>
        )}
      </ScrollView>

      {toast ? (
        <UndoToast
          key={toast.key}
          name={toast.label}
          doneVerb="Filed"
          onUndo={() =>
            unfileM.mutate(
              { ids: toast.ids, ruleKeys: toast.ruleKeys },
              { onError: (e: Error) => Alert.alert("Couldn't undo that", e.message) },
            )
          }
          onDismiss={() => setToast(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.paper },
  scroll: { paddingHorizontal: 16, paddingTop: 54, paddingBottom: 90, gap: 14 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { flex: 1, ...SCREEN_TITLE },
  allDone: {
    backgroundColor: theme.color.success, borderWidth: theme.border, borderColor: theme.color.ink, borderRadius: theme.radius,
    padding: 15, gap: 4, shadowColor: theme.color.ink, shadowOffset: { width: 5, height: 5 }, shadowOpacity: 1, shadowRadius: 0, elevation: 5,
  },
  allDoneTitle: { fontSize: 20, color: theme.on.success, fontFamily: fonts.display700 },
  allDoneBody: { fontSize: 13, color: theme.on.success, fontFamily: fonts.display600 },
  backBtn: {
    height: 46, alignItems: "center", justifyContent: "center", borderRadius: 12, borderWidth: theme.border, borderColor: theme.color.ink,
    backgroundColor: theme.color.gold, shadowColor: theme.color.ink, shadowOffset: { width: 3, height: 3 }, shadowOpacity: 1, shadowRadius: 0, elevation: 3,
  },
  backText: { fontSize: 15, color: theme.color.ink, fontFamily: fonts.display700 },
});
