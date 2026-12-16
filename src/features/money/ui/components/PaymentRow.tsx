import { Pressable, StyleSheet, Text, View } from "react-native";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import type { InboxTxn } from "../api";
import { formatRupees, payeeLabel, type Category } from "../derived";
import { formatWhen } from "../describe";

/** What a payment is filed as, in one word or two. */
export function statusText(t: Pick<InboxTxn, "status" | "categoryId">, categories: Category[]): string {
  if (t.status === "inbox") return "Unsorted";
  if (t.status === "transfer") return "Transfer";
  if (t.status === "ignored") return "Not spending";
  return categories.find((c) => c.id === t.categoryId)?.name ?? "Sorted";
}

/** One payment in a list: payee, when, how it is filed, amount. Tap opens the detail. */
export function PaymentRow({
  t, categories, todayStr, onPress,
}: { t: InboxTxn; categories: Category[]; todayStr: string; onPress: () => void }) {
  const status = statusText(t, categories);
  return (
    <Pressable style={s.line} onPress={onPress} aria-label={`${payeeLabel(t.payeeRaw).name}, ${formatRupees(t.amountPaise)}`}>
      <View style={{ flex: 1 }}>
        <Text style={s.name} numberOfLines={1}>{payeeLabel(t.payeeRaw).name}</Text>
        <Text style={s.meta} numberOfLines={1}>
          {formatWhen(t, todayStr)} · <Text style={t.status === "inbox" ? s.unsorted : undefined}>{status}</Text>
          {t.note ? ` · ${t.note}` : ""}
        </Text>
      </View>
      <Text style={[s.amount, t.direction === "credit" && { color: theme.color.success }, (t.status === "transfer" || t.status === "ignored") && s.faded]}>
        {t.direction === "credit" ? "+" : ""}
        {formatRupees(t.amountPaise)}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: "rgba(36,27,51,0.12)" },
  name: { fontSize: 14.5, color: theme.color.ink, fontFamily: fonts.display700 },
  meta: { fontSize: 12, color: "rgba(36,27,51,0.6)", fontFamily: fonts.display600, marginTop: 1 },
  unsorted: { color: theme.color.ember, fontFamily: fonts.display700 },
  amount: { fontSize: 14.5, color: theme.color.ink, fontFamily: fonts.mono700 },
  faded: { opacity: 0.45 },
});
