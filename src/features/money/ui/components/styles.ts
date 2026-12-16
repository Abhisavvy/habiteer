import { StyleSheet } from "react-native";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";

const MUTED = "rgba(36,27,51,0.6)";
const hard = (n: number) => ({ shadowColor: theme.color.ink, shadowOffset: { width: n, height: n }, shadowOpacity: 1, shadowRadius: 0, elevation: n });

/** Shared look for the money screens: cards, chips, buttons, inputs. */
export const m = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.paper },
  scroll: { paddingHorizontal: 14, paddingTop: 54, paddingBottom: 40, gap: 14 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { flex: 1, fontSize: 22, color: theme.color.ink, fontFamily: fonts.display700 },
  card: {
    backgroundColor: theme.color.card, borderWidth: theme.border, borderColor: theme.color.ink, borderRadius: theme.radius,
    padding: 15, gap: 10, ...hard(4),
  },
  h2: { fontSize: 15, color: theme.color.ink, fontFamily: fonts.mono700 },
  big: { fontSize: 30, color: theme.color.ink, fontFamily: fonts.mono700 },
  body: { fontSize: 14, color: theme.color.ink, fontFamily: fonts.display600 },
  muted: { fontSize: 12.5, color: MUTED, fontFamily: fonts.display600 },
  label: { fontSize: 11, color: MUTED, fontFamily: fonts.mono700, textTransform: "uppercase" },
  amount: { fontSize: 14, color: theme.color.ink, fontFamily: fonts.mono700 },
  credit: { color: theme.color.success },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderWidth: 2, borderColor: theme.color.ink, borderRadius: theme.radii.chip, backgroundColor: "#fff" },
  chipOn: { backgroundColor: theme.color.gold },
  chipText: { fontSize: 13, color: theme.color.ink, fontFamily: fonts.display600 },
  input: {
    height: 44, borderWidth: 2, borderColor: theme.color.ink, borderRadius: 10, paddingHorizontal: 12,
    backgroundColor: "#fff", fontFamily: fonts.display600, fontSize: 15, color: theme.color.ink,
  },
  button: {
    height: 46, alignItems: "center", justifyContent: "center", borderRadius: 12, paddingHorizontal: 14,
    borderWidth: theme.border, borderColor: theme.color.ink, backgroundColor: theme.color.gold, ...hard(3),
  },
  buttonText: { fontSize: 15, color: theme.color.ink, fontFamily: fonts.display700 },
  link: { fontSize: 13.5, color: theme.color.hero, fontFamily: fonts.display700 },
  track: { height: 8, borderRadius: 4, backgroundColor: "rgba(36,27,51,0.1)", overflow: "hidden" },
  fill: { height: 8, borderRadius: 4, backgroundColor: theme.color.hero },
  error: { fontSize: 14, color: theme.color.danger, fontFamily: fonts.display700, textAlign: "center" },
  divider: { height: 1, backgroundColor: "rgba(36,27,51,0.12)" },
});
