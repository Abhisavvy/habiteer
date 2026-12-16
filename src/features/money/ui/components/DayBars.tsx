import { Pressable, StyleSheet, Text, View } from "react-native";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import { formatRupees } from "../derived";

const HEIGHT = 84;

/**
 * One bar per day of the month, scaled to the biggest day. Today's bar is
 * gold; days after today are blank. Tapping a bar opens that day's payments.
 */
export function DayBars({ days, todayIndex, onPick }: { days: number[]; todayIndex: number | null; onPick: (dayIndex: number) => void }) {
  const max = Math.max(...days, 1);
  const peak = days.indexOf(Math.max(...days));
  return (
    <View style={{ gap: 6 }}>
      <View style={s.bars}>
        {days.map((paise, i) => {
          const h = paise > 0 ? Math.max(3, Math.round((paise / max) * HEIGHT)) : 2;
          const future = todayIndex !== null && i > todayIndex;
          return (
            <Pressable
              key={i}
              style={s.col}
              disabled={future || paise <= 0}
              onPress={() => onPick(i)}
              aria-label={`Day ${i + 1}: ${formatRupees(paise, { whole: true })}`}
            >
              <View
                style={[
                  s.bar,
                  { height: h },
                  i === todayIndex && { backgroundColor: theme.color.gold },
                  (future || paise <= 0) && s.empty,
                ]}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={s.axis}>
        {[1, 8, 15, 22, days.length].map((d) => (
          <Text key={d} style={s.tick}>{d}</Text>
        ))}
      </View>
      {days[peak] > 0 ? <Text style={s.tick}>Biggest day: the {ordinal(peak + 1)}, {formatRupees(days[peak], { whole: true })}</Text> : null}
    </View>
  );
}

function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${tail}`;
}

const s = StyleSheet.create({
  bars: { flexDirection: "row", alignItems: "flex-end", height: HEIGHT, gap: 2 },
  col: { flex: 1, height: HEIGHT, justifyContent: "flex-end" },
  bar: { borderRadius: 2, backgroundColor: theme.color.hero },
  empty: { backgroundColor: "rgba(36,27,51,0.12)" },
  axis: { flexDirection: "row", justifyContent: "space-between" },
  tick: { fontSize: 11, color: "rgba(36,27,51,0.55)", fontFamily: fonts.mono700 },
});
