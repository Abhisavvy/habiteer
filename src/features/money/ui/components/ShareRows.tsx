import { Pressable, Text, View } from "react-native";
import { formatRupees } from "../derived";
import type { MoneyUnit } from "../viewStore";
import { m } from "./styles";

export type ShareRow = {
  key: string;
  name: string;
  paise: number;
  pct: number;
  label: string;
  color: string;
  /** A second line, such as "6 payments". */
  sub?: string;
  /** Money in shows a + and the credit colour. */
  credit?: boolean;
  onPress?: () => void;
};

/**
 * Category rows for the overview screens. In % view each row shows its share
 * with a bar that long; in ₹ view, the amount.
 */
export function ShareRows({ rows, unit }: { rows: ShareRow[]; unit: MoneyUnit }) {
  return (
    <View style={{ gap: 10 }}>
      {rows.map((r) => {
        const amount = `${r.credit ? "+" : ""}${formatRupees(r.paise, { whole: true })}`;
        return (
          <Pressable key={r.key} style={{ gap: 4 }} disabled={!r.onPress} onPress={r.onPress} aria-label={`${r.name}, ${amount}, ${r.label}`}>
            <View style={m.row}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: r.color }} />
                <View style={{ flex: 1 }}>
                  <Text style={m.body} numberOfLines={1}>{r.name}</Text>
                  {r.sub ? <Text style={m.muted}>{r.sub}</Text> : null}
                </View>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={[m.amount, r.credit && unit === "rupees" && m.credit]}>{unit === "percent" ? r.label : amount}</Text>
                <Text style={m.muted}>{unit === "percent" ? amount : r.label}</Text>
              </View>
            </View>
            {unit === "percent" ? (
              <View style={m.track}>
                <View style={[m.fill, { width: `${r.pct}%`, backgroundColor: r.color }]} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
