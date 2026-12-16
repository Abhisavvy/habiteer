import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { HardShadow } from "@/components/HardShadow";
import { BackButton } from "@/components/BackButton";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import { UndoToast } from "@/features/completions/components/UndoToast";
import { moneyToday } from "@/features/money/ui/balance";
import type { InboxTxn } from "@/features/money/ui/api";
import { categoriesFor, formatRupees, payeeLabel, rememberByDefault } from "@/features/money/ui/derived";
import { formatDay, formatWhen, paidFrom, sourceLabel } from "@/features/money/ui/describe";
import {
  useCategoriesQuery, useDeleteManual, useFileTransaction, useIgnoreTransaction, useMarkTransfer, usePayeeHistoryQuery,
  useSetNote, useTransactionQuery, useUnfile,
} from "@/features/money/ui/useMoney";
import { statusText } from "@/features/money/ui/components/PaymentRow";
import { m } from "@/features/money/ui/components/styles";
import { PaperBackground } from "@/components/PaperBackground";
import { goBack } from "@/features/navigation/goBack";

type Toast = { key: number; label: string; undo: () => void };
type Prev = Pick<InboxTxn, "status" | "categoryId">;

/**
 * One payment, everything known about it (PLAN-money-insights.md §3–4): when,
 * who, which card or account, where the record came from, the bank's own
 * message, and every other payment to the same payee. Sorting, notes,
 * transfer and "not spending" can all be changed here and undone.
 */
export default function PaymentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const todayStr = moneyToday();
  const txnQ = useTransactionQuery(id);
  const histQ = usePayeeHistoryQuery(id);
  const catsQ = useCategoriesQuery();
  const fileM = useFileTransaction();
  const transferM = useMarkTransfer();
  const unfileM = useUnfile();
  const ignoreM = useIgnoreTransaction();
  const noteM = useSetNote();
  const deleteM = useDeleteManual();

  const t = txnQ.data;
  // Income only for money coming in, and first; transfers have their own button.
  const cats = t ? categoriesFor(t.direction, catsQ.data ?? []) : [];
  const [remember, setRemember] = useState(false);
  const [note, setNote] = useState("");
  const [showRaw, setShowRaw] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  useEffect(() => setNote(t?.note ?? ""), [t?.note]);
  // Set once the payment loads (and again if it moves in or out of the inbox).
  useEffect(() => {
    if (t) setRemember(rememberByDefault(t.status));
  }, [t?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (txnQ.isLoading) return <View style={m.root}><ActivityIndicator style={{ marginTop: 80 }} /></View>;
  if (!t) {
    return (
      <View style={m.root}>
        <View style={[m.scroll, { flex: 0 }]}>
          <BackButton fallback="/money" />
          <Text style={m.error}>This payment is gone, or couldn't be loaded.</Text>
        </View>
      </View>
    );
  }

  const manual = t.source === "manual";
  const incoming = t.direction === "credit";
  const canRemember = !manual && t.payeeKey !== "";
  const label = payeeLabel(t.payeeRaw);
  const busy = fileM.isPending || transferM.isPending || unfileM.isPending || ignoreM.isPending;
  const fail = (e: Error) => Alert.alert("Couldn't change that", e.message);

  /** Puts this payment back the way it was before a change. */
  const restore = (prev: Prev) => {
    if (prev.status === "confirmed" && prev.categoryId) return fileM.mutate({ id: t.id, categoryId: prev.categoryId, remember: false }, { onError: fail });
    if (prev.status === "transfer") return transferM.mutate({ id: t.id, remember: false }, { onError: fail });
    if (prev.status === "ignored") return ignoreM.mutate(t.id, { onError: fail });
    unfileM.mutate({ ids: [t.id], ruleKeys: [] }, { onError: fail });
  };
  const prev: Prev = { status: t.status, categoryId: t.categoryId };

  const onCategory = (categoryId: string, name: string) =>
    fileM.mutate(
      { id: t.id, categoryId, remember: remember && canRemember },
      {
        onSuccess: (res) => {
          const others = res.filedIds.filter((x) => x !== t.id);
          setToast({
            key: Date.now(),
            label: others.length ? `${others.length + 1} payments → ${name}` : `→ ${name}`,
            undo: () => {
              if (others.length || res.createdRuleKeys.length) unfileM.mutate({ ids: others, ruleKeys: res.createdRuleKeys });
              restore(prev);
            },
          });
        },
        onError: fail,
      },
    );

  const onTransfer = () =>
    transferM.mutate(
      { id: t.id, remember: remember && canRemember },
      {
        onSuccess: (res) => {
          const others = res.filedIds.filter((x) => x !== t.id);
          setToast({
            key: Date.now(),
            label: "Marked as transfer",
            undo: () => {
              if (others.length || res.createdRuleKeys.length) unfileM.mutate({ ids: others, ruleKeys: res.createdRuleKeys });
              restore(prev);
            },
          });
        },
        onError: fail,
      },
    );

  const onIgnore = () =>
    ignoreM.mutate(t.id, {
      onSuccess: (was) =>
        setToast({
          key: Date.now(),
          label: incoming ? "Not counted" : "Not counted as spending",
          undo: () => restore({ status: was.prevStatus, categoryId: was.prevCategoryId }),
        }),
      onError: fail,
    });

  const onCountAgain = () =>
    unfileM.mutate({ ids: [t.id], ruleKeys: [] }, {
      onSuccess: () => setToast({ key: Date.now(), label: "Back in the inbox", undo: () => restore(prev) }),
      onError: fail,
    });

  const onDelete = () =>
    Alert.alert("Delete this cash payment?", "It can't be undone.", [
      { text: "Keep it", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => deleteM.mutate(t.id, { onSuccess: () => goBack("/money", router), onError: fail }) },
    ]);

  const noteChanged = note.trim() !== (t.note ?? "");
  const hist = histQ.data;

  return (
    <View style={m.root}>
      <PaperBackground id="payment-bg" />
      <ScrollView contentContainerStyle={m.scroll} keyboardShouldPersistTaps="handled">
        <View style={m.headerRow}>
          <BackButton fallback="/money" />
          <Text style={m.title}>Payment</Text>
        </View>

        <HardShadow style={m.card}>
          <Text style={[m.big, t.direction === "credit" && m.credit]}>
            {t.direction === "credit" ? "+" : ""}
            {formatRupees(t.amountPaise)}
          </Text>
          <Text style={{ fontSize: 18, color: theme.color.ink, fontFamily: fonts.display700 }}>{label.name}</Text>
          {label.detail ? <Text style={m.muted}>{label.detail}</Text> : null}
          <View style={m.divider} />
          <Fact k="When" v={formatWhen(t, todayStr)} />
          <Fact k="Paid from" v={paidFrom(t)} />
          <Fact k="Came from" v={sourceLabel(t.source)} />
          <Fact k="Filed as" v={statusText(t, catsQ.data ?? [])} />
        </HardShadow>

        <HardShadow style={m.card}>
          <Text style={m.h2}>Category</Text>
          <View style={m.chipRow}>
            {cats.map((c) => (
              <Pressable
                key={c.id}
                style={[m.chip, t.status === "confirmed" && t.categoryId === c.id && m.chipOn]}
                disabled={busy}
                onPress={() => onCategory(c.id, c.name)}
              >
                <Text style={m.chipText}>{c.name}</Text>
              </Pressable>
            ))}
          </View>
          {canRemember ? (
            <View style={m.row}>
              <Text style={[m.body, { flex: 1 }]}>Also file {label.name}'s other unsorted payments, and future ones</Text>
              <Switch value={remember} onValueChange={setRemember} trackColor={{ true: theme.color.hero }} />
            </View>
          ) : null}
          <View style={{ flexDirection: "row", gap: 10 }}>
            {t.status === "transfer" || t.status === "ignored" ? (
              <HardShadow style={[m.button, { flex: 1, backgroundColor: "#fff" }]} disabled={busy} onPress={onCountAgain}>
                <Text style={m.buttonText}>{incoming ? "Count it again" : "Count as spending"}</Text>
              </HardShadow>
            ) : (
              <>
                <HardShadow style={[m.button, { flex: 1, backgroundColor: theme.color.info }]} disabled={busy} onPress={onTransfer}>
                  <Text style={[m.buttonText, { color: theme.on.info }]}>↔ Transfer</Text>
                </HardShadow>
                <HardShadow style={[m.button, { flex: 1, backgroundColor: "#fff" }]} disabled={busy} onPress={onIgnore}>
                  <Text style={m.buttonText}>{incoming ? "Don't count it" : "Not spending"}</Text>
                </HardShadow>
              </>
            )}
          </View>
          <Text style={m.muted}>
            {incoming
              ? "Income goes in an income category. A refund? File it under what you bought; it comes off that spending. Transfer: between your accounts. Don't count it: a duplicate or a reversal."
              : "Transfer: between your accounts, a card bill or an investment. Not spending: a refund, a duplicate, money you got back."}
          </Text>
        </HardShadow>

        <HardShadow style={m.card}>
          <Text style={m.h2}>Note</Text>
          <TextInput
            style={[m.input, { height: 64, paddingTop: 10, textAlignVertical: "top" }]}
            value={note}
            onChangeText={setNote}
            placeholder="What was this? (only you see it)"
            placeholderTextColor="rgba(36,27,51,0.4)"
            multiline
            maxLength={280}
          />
          {noteChanged ? (
            <HardShadow
              style={m.primary}
              disabled={noteM.isPending}
              onPress={() => noteM.mutate({ id: t.id, note }, { onError: fail })}
            >
              <Text style={m.primaryText}>{noteM.isPending ? "Saving…" : "Save note"}</Text>
            </HardShadow>
          ) : null}
        </HardShadow>

        {hist && hist.payments > 0 ? (
          <HardShadow style={m.card}>
            <Text style={m.h2}>This payee</Text>
            <Text style={m.body}>
              {hist.payments} other payment{hist.payments === 1 ? "" : "s"}, {formatRupees(hist.totalPaise)} in total
              {hist.lastOn ? `, last on ${formatDay(hist.lastOn, todayStr)}` : ""}.
            </Text>
            {hist.recent.map((r) => (
              <Pressable key={r.id} style={m.row} onPress={() => router.push(`/money/${r.id}`)}>
                <Text style={m.muted}>
                  {formatDay(r.occurredOn, todayStr)} · {statusText(r, catsQ.data ?? [])}
                </Text>
                <Text style={[m.amount, r.direction === "credit" && m.credit]}>
                  {r.direction === "credit" ? "+" : ""}
                  {formatRupees(r.amountPaise)}
                </Text>
              </Pressable>
            ))}
          </HardShadow>
        ) : null}

        {t.source === "sms" || t.source === "email" ? (
          <HardShadow style={m.card}>
            <Pressable onPress={() => setShowRaw((v) => !v)} style={m.row}>
              <Text style={m.h2}>The bank's message</Text>
              <Text style={m.link}>{showRaw ? "Hide" : "Show"}</Text>
            </Pressable>
            {showRaw ? (
              t.rawBody ? (
                <Text style={{ fontSize: 13, color: theme.color.ink, fontFamily: fonts.mono700 }} selectable>{t.rawBody}</Text>
              ) : (
                <Text style={m.muted}>The bank's text is kept for 30 days after it arrives, and this one has been cleared.</Text>
              )
            ) : null}
          </HardShadow>
        ) : null}

        {manual ? (
          <View style={{ flexDirection: "row", gap: 10 }}>
            <HardShadow style={[m.primary, { flex: 1 }]} onPress={() => router.push({ pathname: "/money/add", params: { id: t.id } })}>
              <Text style={m.primaryText}>Edit</Text>
            </HardShadow>
            <HardShadow style={[m.button, { flex: 1, backgroundColor: theme.color.danger }]} disabled={deleteM.isPending} onPress={onDelete}>
              <Text style={[m.buttonText, { color: theme.on.danger }]}>Delete</Text>
            </HardShadow>
          </View>
        ) : (
          <Text style={[m.muted, { textAlign: "center" }]}>Amounts and dates from the bank can't be edited. Add a note or mark it "not spending" instead.</Text>
        )}
      </ScrollView>

      {toast ? (
        <UndoToast key={toast.key} name={toast.label} doneVerb="Saved" onUndo={toast.undo} onDismiss={() => setToast(null)} />
      ) : null}
    </View>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <View style={m.row}>
      <Text style={m.label}>{k}</Text>
      <Text style={[m.body, { flexShrink: 1, textAlign: "right" }]}>{v}</Text>
    </View>
  );
}
