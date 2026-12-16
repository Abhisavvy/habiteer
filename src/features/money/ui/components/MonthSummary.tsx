import { StyleSheet, Text, View } from "react-native";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import { formatRupees, type MonthRow } from "../derived";

/** This month's sorted spending, one bar per category against its monthly budget. */
export function MonthSummary({ rows, totalPaise, unsortedPaise }: { rows: MonthRow[]; totalPaise: number; unsortedPaise: number }) {
  return (
    <HardShadow style={s.card}>
      <Text style={s.title}>This month</Text>
      <Text style={s.total}>{formatRupees(totalPaise)}</Text>
      {unsortedPaise > 0 ? <Text style={s.muted}>Plus {formatRupees(unsortedPaise)} still to sort.</Text> : null}
      {rows.length === 0 ? <Text style={s.muted}>Nothing sorted this month yet.</Text> : null}
      {rows.map((r) => {
        const over = r.budgetPaise > 0 && r.spentPaise > r.budgetPaise;
        const pct = r.budgetPaise > 0 ? Math.min(1, r.spentPaise / r.budgetPaise) : 0;
        return (
          <View key={r.categoryId} style={{ gap: 4 }}>
            <View style={s.row}>
              <Text style={s.name} numberOfLines={1}>{r.name}</Text>
              <Text style={[s.amount, over && { color: theme.color.danger }]}>
                {formatRupees(r.spentPaise)}
                {r.budgetPaise > 0 ? ` / ${formatRupees(r.budgetPaise)}` : ""}
              </Text>
            </View>
            {r.budgetPaise > 0 ? (
              <View style={s.track}>
                <View style={[s.fill, { width: `${pct * 100}%` }, over && { backgroundColor: theme.color.danger }]} />
              </View>
            ) : null}
          </View>
        );
      })}
    </HardShadow>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: theme.color.card, borderWidth: theme.border, borderColor: theme.color.ink, borderRadius: theme.radius,
    padding: 15, gap: 10, shadowColor: theme.color.ink, shadowOffset: { width: 5, height: 5 }, shadowOpacity: 1, shadowRadius: 0, elevation: 5,
  },
  title: { fontSize: 17, color: theme.color.ink, fontFamily: fonts.display700 },
  total: { fontSize: 28, color: theme.color.ink, fontFamily: fonts.mono700 },
  muted: { fontSize: 12, color: "rgba(36,27,51,0.6)", fontFamily: fonts.display600 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  name: { flex: 1, fontSize: 14, color: theme.color.ink, fontFamily: fonts.display600 },
  amount: { fontSize: 13, color: theme.color.ink, fontFamily: fonts.mono700 },
  track: { height: 10, borderRadius: 6, borderWidth: 2, borderColor: theme.color.ink, backgroundColor: "#fff", overflow: "hidden" },
  fill: { height: "100%", backgroundColor: theme.color.success },
});
