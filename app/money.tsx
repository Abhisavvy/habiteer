import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import { UndoToast } from "@/features/completions/components/UndoToast";
import { weekStart } from "@/features/gamification/dates";
import { today } from "@/features/trackables/today";
import { filesWith, formatRupees, monthSummary, payeeLabel, rulesFiledSince, sortByPayee, topCategories } from "@/features/money/ui/derived";
import type { FileResult } from "@/features/money/ui/api";
import {
  useBudgetsQuery, useCategoriesQuery, useCreateCategory, useFileTransaction, useInboxQuery,
  useMarkTransfer, useSinceQuery, useUnfile,
} from "@/features/money/ui/useMoney";
import { SortCard } from "@/features/money/ui/components/SortCard";
import { MonthSummary } from "@/features/money/ui/components/MonthSummary";

type Toast = { key: number; label: string; ids: string[]; ruleKeys: string[] };

/**
 * Money — sort the loot (PLAN-money-p1b.md). One unsorted payment at a time:
 * one tap files it, and "Always file … here" turns that tap into a rule for
 * every payment from the same payee. When the inbox is empty, this month's
 * spending against budgets and the rules' work this week.
 */
export default function Money() {
  const todayStr = today();
  const monthStart = `${todayStr.slice(0, 8)}01`;
  const week = weekStart(todayStr);
  const since = week < monthStart ? week : monthStart;

  const inboxQ = useInboxQuery();
  const catsQ = useCategoriesQuery();
  const budgetsQ = useBudgetsQuery();
  const sinceQ = useSinceQuery(since);
  const fileM = useFileTransaction();
  const transferM = useMarkTransfer();
  const unfileM = useUnfile();
  const createCat = useCreateCategory();

  const [skip, setSkip] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);

  // Biggest payee first, so each "Always" tap files the most.
  const inbox = useMemo(() => sortByPayee(inboxQ.data ?? []), [inboxQ.data]);
  const cats = catsQ.data ?? [];
  const recent = sinceQ.data ?? [];
  const current = inbox.length ? inbox[skip % inbox.length] : null;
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

  const onFile = (categoryId: string, remember: boolean) => {
    if (!current) return;
    const name = cats.find((c) => c.id === categoryId)?.name ?? "category";
    fileM.mutate({ id: current.id, categoryId, remember }, { onSuccess: (res) => done(res, name), onError: fail });
  };
  const onTransfer = (remember: boolean) => {
    if (!current) return;
    transferM.mutate({ id: current.id, remember }, { onSuccess: (res) => done(res, "Transfer"), onError: fail });
  };
  const onNewCategory = (name: string) => {
    if (!current) return;
    createCat.mutate(name, { onSuccess: (c) => onFile(c.id, current.payeeKey !== ""), onError: fail });
  };

  const loading = inboxQ.isLoading || catsQ.isLoading;
  const summary = monthSummary(recent, cats, budgetsQ.data ?? [], monthStart);
  const rulesThisWeek = rulesFiledSince(recent, week);
  const latest = recent.filter((t) => t.status !== "inbox").slice(0, 12);
  const catName = (id: string | null) => cats.find((c) => c.id === id)?.name ?? "";

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.headerRow}>
          <HardShadow style={styles.iconBtn} onPress={() => router.back()} aria-label="Back">
            <ArrowLeft size={18} strokeWidth={2.5} color={theme.color.ink} />
          </HardShadow>
          <Text style={styles.title}>Money</Text>
        </View>

        {loading ? (
          <ActivityIndicator style={{ marginTop: 20 }} />
        ) : current ? (
          <SortCard
            key={current.id}
            txn={current}
            top={topCategories(cats, recent, 4)}
            all={cats}
            remaining={inbox.length}
            filesCount={filesWith(current, inbox)}
            busy={busy}
            onFile={onFile}
            onTransfer={onTransfer}
            onSkip={() => setSkip((s) => s + 1)}
            onNewCategory={onNewCategory}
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
            <MonthSummary rows={summary.rows} totalPaise={summary.totalPaise} unsortedPaise={summary.unsortedPaise} />
            {latest.length ? (
              <View style={{ gap: 8 }}>
                <Text style={styles.section}>Latest</Text>
                {latest.map((t) => (
                  <View key={t.id} style={styles.line}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.lineName} numberOfLines={1}>{payeeLabel(t.payeeRaw).name}</Text>
                      <Text style={styles.lineMeta}>
                        {t.occurredOn} · {t.status === "transfer" ? "Transfer" : catName(t.categoryId)}
                      </Text>
                    </View>
                    <Text style={[styles.lineAmount, t.direction === "credit" && { color: theme.color.success }]}>
                      {t.direction === "credit" ? "+" : ""}
                      {formatRupees(t.amountPaise)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {toast ? (
        <UndoToast
          key={toast.key}
          name={toast.label}
          doneVerb="Filed"
          onUndo={() =>
            unfileM.mutate({ ids: toast.ids, ruleKeys: toast.ruleKeys }, { onError: (e: Error) => Alert.alert("Couldn't undo that", e.message) })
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
  iconBtn: {
    width: 36, height: 36, borderWidth: theme.border, borderColor: theme.color.ink, backgroundColor: "#fff", borderRadius: 10,
    alignItems: "center", justifyContent: "center",
    shadowColor: theme.color.ink, shadowOffset: { width: 2, height: 2 }, shadowOpacity: 1, shadowRadius: 0, elevation: 2,
  },
  title: { flex: 1, fontSize: 22, color: theme.color.ink, fontFamily: fonts.display700 },
  allDone: {
    backgroundColor: theme.color.success, borderWidth: theme.border, borderColor: theme.color.ink, borderRadius: theme.radius,
    padding: 15, gap: 4, shadowColor: theme.color.ink, shadowOffset: { width: 5, height: 5 }, shadowOpacity: 1, shadowRadius: 0, elevation: 5,
  },
  allDoneTitle: { fontSize: 20, color: theme.on.success, fontFamily: fonts.display700 },
  allDoneBody: { fontSize: 13, color: theme.on.success, fontFamily: fonts.display600 },
  section: { fontSize: 15, color: theme.color.ink, fontFamily: fonts.mono700 },
  line: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "rgba(36,27,51,0.12)" },
  lineName: { fontSize: 14, color: theme.color.ink, fontFamily: fonts.display600 },
  lineMeta: { fontSize: 11.5, color: "rgba(36,27,51,0.55)", fontFamily: fonts.display600 },
  lineAmount: { fontSize: 14, color: theme.color.ink, fontFamily: fonts.mono700 },
});
