import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import type { InboxTxn } from "../api";
import { formatRupees, payeeLabel, type Category } from "../derived";
import { formatWhen, paidFrom } from "../describe";
import { sortKeyAction } from "../sortKeys";
import { moneyToday } from "@/features/money/ui/balance";

/**
 * One unsorted payment and every way to sort it: the top categories as big
 * buttons, the rest behind "More", a new category, Transfer, or Skip. The
 * "Always file … here" switch is on by default, because a rule is what makes
 * the next payment from this payee cost zero taps.
 *
 * Money coming in gets income categories as the big buttons, one-tap
 * suggestions for the common ones you don't have yet, and spending categories
 * under More for refunds. A category typed here for a credit is an income one.
 */
export function SortCard({
  txn,
  choices,
  remaining,
  filesCount,
  busy,
  onFile,
  onTransfer,
  onSkip,
  onNewCategory,
  onOpen,
}: {
  txn: InboxTxn;
  /** From sortChoices(): big buttons, the More list, and income names to create in one tap. */
  choices: { top: Category[]; rest: Category[]; suggestions: string[] };
  remaining: number;
  /** Payments that "Always file here" files in this tap, this one included. */
  filesCount: number;
  busy: boolean;
  onFile: (categoryId: string, remember: boolean) => void;
  onTransfer: (remember: boolean) => void;
  onSkip: () => void;
  /** Creates the category (income for a credit) and files this payment there; `remember` makes the rule. */
  onNewCategory: (name: string, remember: boolean) => void;
  /** Opens the payment's detail: the bank's message, this payee's history, notes. */
  onOpen: () => void;
}) {
  const [remember, setRemember] = useState(true);
  const [more, setMore] = useState(false);
  const [draft, setDraft] = useState("");
  const label = payeeLabel(txn.payeeRaw);
  const canRemember = txn.payeeKey !== "";
  const incoming = txn.direction === "credit";
  const { top, rest, suggestions } = choices;
  const web = Platform.OS === "web";

  // Desktop sorting (web only): 1–4 file into the buttons below, T marks a transfer, S skips.
  useEffect(() => {
    if (!web || busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const el = document.activeElement as HTMLElement | null;
      const inField = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      const action = sortKeyAction({ key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, inField }, top.length);
      if (!action) return;
      e.preventDefault();
      if (action.kind === "file") onFile(top[action.index].id, remember && canRemember);
      else if (action.kind === "transfer") onTransfer(remember && canRemember);
      else onSkip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [web, busy, top, remember, canRemember, onFile, onTransfer, onSkip]);

  return (
    <HardShadow style={s.card}>
      <Text style={s.count}>{remaining} to sort</Text>
      <Text style={[s.amount, txn.direction === "credit" && { color: theme.color.success }]}>
        {txn.direction === "credit" ? "+" : ""}
        {formatRupees(txn.amountPaise)}
      </Text>
      <Pressable onPress={onOpen} aria-label="Payment details" style={{ gap: 3 }}>
        <Text style={s.payee} numberOfLines={2}>{label.name}</Text>
        <Text style={s.meta}>
          {formatWhen(txn, moneyToday())}
          {"\n"}
          {paidFrom(txn)}
          {label.detail ? ` · ${label.detail}` : ""}
        </Text>
        <Text style={s.link}>Details, bank message and history ›</Text>
      </Pressable>

      <View style={s.grid}>
        {top.map((c, i) => (
          <HardShadow key={c.id} style={s.catBtn} disabled={busy} onPress={() => onFile(c.id, remember && canRemember)} haptic="medium">
            <Text style={s.catText} numberOfLines={1}>{web && i < 4 ? `${i + 1}  ${c.name}` : c.name}</Text>
          </HardShadow>
        ))}
      </View>

      {incoming && suggestions.length ? (
        <View style={{ gap: 6 }}>
          <Text style={s.hint}>{top.length ? "Or file it as new income:" : "Where did this money come from?"}</Text>
          <View style={s.chipRow}>
            {suggestions.map((name) => (
              <Pressable key={name} style={[s.chip, s.chipNew]} disabled={busy} onPress={() => onNewCategory(name, remember && canRemember)} aria-label={`New income category ${name}`}>
                <Text style={s.chipText}>+ {name}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {more ? (
        <View style={{ gap: 8 }}>
          {incoming && rest.length ? <Text style={s.hint}>A refund? File it under what you bought. It comes off that spending.</Text> : null}
          <View style={s.chipRow}>
            {rest.map((c) => (
              <Pressable key={c.id} style={s.chip} disabled={busy} onPress={() => onFile(c.id, remember && canRemember)}>
                <Text style={s.chipText}>{c.name}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              style={s.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={incoming ? "New income category" : "New category"}
              placeholderTextColor="rgba(36,27,51,0.4)"
              onSubmitEditing={() => draft.trim() && (onNewCategory(draft.trim(), remember && canRemember), setDraft(""))}
              returnKeyType="done"
              maxLength={30}
            />
            <HardShadow style={[s.catBtn, { width: 64, flexBasis: 64 }]} disabled={!draft.trim()} onPress={() => (onNewCategory(draft.trim(), remember && canRemember), setDraft(""))}>
              <Text style={s.catText}>Add</Text>
            </HardShadow>
          </View>
        </View>
      ) : (
        <Pressable onPress={() => setMore(true)}>
          <Text style={s.link}>More categories</Text>
        </Pressable>
      )}

      {canRemember ? (
        <View style={s.rememberRow}>
          <Text style={s.rememberText} numberOfLines={2}>
            Always file {label.name} here{filesCount > 1 ? ` · ${filesCount} payments now` : ""}
          </Text>
          <Switch value={remember} onValueChange={setRemember} trackColor={{ true: theme.color.hero }} />
        </View>
      ) : null}

      <View style={{ flexDirection: "row", gap: 10 }}>
        <HardShadow style={[s.wideBtn, { backgroundColor: theme.color.info }]} disabled={busy} onPress={() => onTransfer(remember && canRemember)}>
          <Text style={[s.catText, { color: theme.on.info }]}>↔ Transfer</Text>
        </HardShadow>
        <HardShadow style={[s.wideBtn, { backgroundColor: theme.color.paper }]} disabled={busy} onPress={onSkip}>
          <Text style={s.catText}>Skip</Text>
        </HardShadow>
      </View>
      <Text style={s.hint}>Transfer: money between you two, a card bill or an investment. It never counts as spending.</Text>
      {web ? <Text style={s.hint}>Keys: 1–4 file into the buttons above, T is Transfer, S skips.</Text> : null}
    </HardShadow>
  );
}

const shadow = { shadowColor: theme.color.ink, shadowOffset: { width: 3, height: 3 }, shadowOpacity: 1, shadowRadius: 0, elevation: 3 };
const s = StyleSheet.create({
  card: {
    backgroundColor: theme.color.card, borderWidth: theme.border, borderColor: theme.color.ink, borderRadius: theme.radius,
    padding: 16, gap: 10, shadowColor: theme.color.ink, shadowOffset: { width: 5, height: 5 }, shadowOpacity: 1, shadowRadius: 0, elevation: 5,
  },
  count: { fontSize: 12, color: "rgba(36,27,51,0.55)", fontFamily: fonts.mono700, textTransform: "uppercase" },
  amount: { fontSize: 34, color: theme.color.ink, fontFamily: fonts.mono700 },
  payee: { fontSize: 18, color: theme.color.ink, fontFamily: fonts.display700 },
  meta: { fontSize: 12, color: "rgba(36,27,51,0.6)", fontFamily: fonts.display600 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 },
  catBtn: {
    flexGrow: 1, flexBasis: "45%", height: 48, alignItems: "center", justifyContent: "center", borderRadius: 12,
    borderWidth: theme.border, borderColor: theme.color.ink, backgroundColor: theme.color.gold, ...shadow,
  },
  catText: { fontSize: 15, color: theme.color.ink, fontFamily: fonts.display700 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderWidth: 2, borderColor: theme.color.ink, borderRadius: theme.radii.chip, backgroundColor: "#fff" },
  chipText: { fontSize: 13, color: theme.color.ink, fontFamily: fonts.display600 },
  chipNew: { borderStyle: "dashed", backgroundColor: theme.color.paper },
  input: {
    flex: 1, height: 44, borderWidth: 2, borderColor: theme.color.ink, borderRadius: 10, paddingHorizontal: 12,
    backgroundColor: "#fff", fontFamily: fonts.display600, fontSize: 14, color: theme.color.ink,
  },
  link: { fontSize: 13, color: theme.color.hero, fontFamily: fonts.display700 },
  rememberRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  rememberText: { flex: 1, fontSize: 13, color: theme.color.ink, fontFamily: fonts.display600 },
  wideBtn: {
    flex: 1, height: 46, alignItems: "center", justifyContent: "center", borderRadius: 12,
    borderWidth: theme.border, borderColor: theme.color.ink, ...shadow,
  },
  hint: { fontSize: 11.5, color: "rgba(36,27,51,0.55)", fontFamily: fonts.display600 },
});
