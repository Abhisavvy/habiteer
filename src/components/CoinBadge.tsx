import { StyleSheet, Text } from "react-native";
import { HardShadow } from "@/components/HardShadow";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";

/**
 * The coin balance as one gold pill (PLAN-ui-consistency.md §4). Used in every
 * header that shows coins (Today, Rewards, Goals), so the balance always reads
 * the same.
 */
export function CoinBadge({ value }: { value: number }) {
  return (
    <HardShadow style={styles.badge} aria-label={`${value} coins`}>
      <Text style={styles.text}>
        🪙 <AnimatedNumber value={value} />
      </Text>
    </HardShadow>
  );
}

const styles = StyleSheet.create({
  // Coins dominate the header (filled yellow, hard offset shadow, larger mono):
  // the payout the product is built around gets top visual weight.
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: theme.border,
    borderColor: theme.color.ink,
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 6,
    backgroundColor: theme.color.yellow,
    shadowColor: theme.color.ink,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 4,
  },
  text: { fontWeight: "700", fontSize: 16, color: theme.color.ink, fontFamily: fonts.mono700 },
});
