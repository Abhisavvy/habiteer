import { Text, View } from "react-native";
import { HardShadow } from "@/components/HardShadow";
import { cuisineLabel } from "../cuisines";
import type { Recipe } from "../types";
import { StepTimer } from "./StepTimer";
import { r } from "./styles";

/**
 * A full recipe: what you have, what's assumed, what's missing (with swaps),
 * steps with timers, the safety line, then "I cooked it" and a rating.
 */
export function RecipeView({
  recipe,
  rating,
  cookedToday,
  busy,
  onCooked,
  onRate,
}: {
  recipe: Recipe;
  rating: -1 | 0 | 1;
  cookedToday: boolean;
  busy: boolean;
  onCooked: () => void;
  onRate: (rating: -1 | 0 | 1) => void;
}) {
  return (
    <View style={{ gap: 14 }}>
      <HardShadow style={r.card}>
        <Text style={[r.h2, { fontSize: 20 }]}>{recipe.title}</Text>
        <Text style={r.mono}>
          ⏱ {recipe.minutes} min · 🍽 serves {recipe.servings} · {cuisineLabel(recipe.cuisine)}
        </Text>
      </HardShadow>

      <HardShadow style={r.card}>
        <Text style={r.h2}>From your kitchen</Text>
        {recipe.uses.map((u) => (
          <Text key={u.item} style={r.body}>
            • {u.item} — {u.qty}
          </Text>
        ))}
        {recipe.staples.length ? <Text style={r.muted}>Plus: {recipe.staples.join(", ")}</Text> : null}
        {recipe.missing.map((m) => (
          <Text key={m.item} style={r.body}>
            ✳ {m.item}
            {m.optional ? " (optional)" : ""}
            {m.swap ? ` — or ${m.swap}` : ""}
          </Text>
        ))}
      </HardShadow>

      <HardShadow style={r.card}>
        <Text style={r.h2}>Steps</Text>
        {recipe.steps.map((s, i) => (
          <View key={i} style={{ gap: 6 }}>
            <Text style={r.body}>
              {i + 1}. {s.text}
            </Text>
            {s.timer_sec ? <StepTimer seconds={s.timer_sec} /> : null}
          </View>
        ))}
        {recipe.safety ? <Text style={[r.body, { fontStyle: "italic" }]}>⚠️ {recipe.safety}</Text> : null}
      </HardShadow>

      <HardShadow
        style={[r.button, (cookedToday || busy) && r.buttonQuiet]}
        disabled={cookedToday || busy}
        onPress={onCooked}
        haptic="medium"
      >
        <Text style={cookedToday || busy ? r.buttonQuietText : r.buttonText}>
          {cookedToday ? "Cooked today ✓" : busy ? "Logging…" : "🍳 I cooked it"}
        </Text>
      </HardShadow>

      <View style={{ flexDirection: "row", gap: 10, justifyContent: "center" }}>
        <HardShadow style={[r.chip, rating === 1 && r.chipOn]} onPress={() => onRate(rating === 1 ? 0 : 1)} aria-label="Liked it">
          <Text style={r.chipText}>👍 Keep it</Text>
        </HardShadow>
        <HardShadow style={[r.chip, rating === -1 && r.chipOn]} onPress={() => onRate(rating === -1 ? 0 : -1)} aria-label="Didn't like it">
          <Text style={r.chipText}>👎 Not again</Text>
        </HardShadow>
      </View>
    </View>
  );
}
