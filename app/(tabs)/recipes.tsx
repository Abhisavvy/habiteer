import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { ArrowLeft, Settings2 } from "lucide-react-native";
import { useAddAction } from "@/features/navigation/addAction";
import { HardShadow } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import { useCompleteTrackable } from "@/features/completions/useCompletions";
import { useCreateTrackable, useTrackablesQuery } from "@/features/trackables/useTrackables";
import { COOK_AT_HOME, presetToFormValues } from "@/features/trackables/presets";
import { today } from "@/features/trackables/today";
import { RecipeRequestError, type SavedRecipe } from "@/features/recipes/api";
import { cookAction, recipeErrorCopy } from "@/features/recipes/cooked";
import { CUISINES } from "@/features/recipes/cuisines";
import { TIME_CAPS } from "@/features/recipes/constants";
import type { CuisineId, Recipe, RecipeAsk, RecipeOption, RecipePrefs, TimeCap } from "@/features/recipes/types";
import {
  useAddPantryItems, useAskOptions, useAskRecipe, useMarkCooked, usePantryQuery, useRateRecipe,
  useRecipePrefsQuery, useRemovePantryItem, useSaveRecipePrefs, useSavedRecipesQuery,
} from "@/features/recipes/useRecipes";
import { ChoiceChips } from "@/features/recipes/components/ChoiceChips";
import { OptionCard } from "@/features/recipes/components/OptionCard";
import { PantryChips } from "@/features/recipes/components/PantryChips";
import { PrefsSheet } from "@/features/recipes/components/PrefsSheet";
import { RecipeView } from "@/features/recipes/components/RecipeView";
import { r } from "@/features/recipes/components/styles";

/** The recipe being read: a fresh one from the model, or a saved one from "Cook again". */
type Open = { id: string; recipe: Recipe };

/**
 * Recipes tab: "What can I cook?" — pantry chips, a cuisine and a time cap
 * give three short options; tapping one fetches the full recipe. "I cooked
 * it" completes the Cook at home habit through the normal completion path.
 * The + adds pantry items. See PLAN-recipes.md and PLAN-money-insights.md §2.
 */
export default function Recipes() {
  const prefsQ = useRecipePrefsQuery();
  const pantryQ = usePantryQuery();
  const savedQ = useSavedRecipesQuery();
  const trackablesQ = useTrackablesQuery();
  const savePrefs = useSaveRecipePrefs();
  const addItems = useAddPantryItems();
  const removeItem = useRemovePantryItem();
  const askOptions = useAskOptions();
  const askRecipe = useAskRecipe();
  const rate = useRateRecipe();
  const markCooked = useMarkCooked();
  const createTrackable = useCreateTrackable();
  const complete = useCompleteTrackable();

  const [editingPrefs, setEditingPrefs] = useState(false);
  const [cuisine, setCuisine] = useState<CuisineId>("north_indian");
  const [minutes, setMinutes] = useState<TimeCap>(30);
  const [options, setOptions] = useState<RecipeOption[] | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pantryInput = useRef<TextInput | null>(null);
  const scroll = useRef<ScrollView | null>(null);

  // The footer +: back to the pantry, ready to type.
  const setAddHandler = useAddAction((s) => s.setHandler);
  useFocusEffect(
    useCallback(() => {
      setAddHandler(() => {
        setOpen(null);
        setEditingPrefs(false);
        scroll.current?.scrollTo({ y: 0, animated: true });
        setTimeout(() => pantryInput.current?.focus(), 250);
      });
      return () => setAddHandler(null);
    }, [setAddHandler]),
  );

  const prefs = prefsQ.data ?? null;
  const pantry = pantryQ.data ?? [];
  const saved: SavedRecipe | undefined = open ? savedQ.data?.find((s) => s.id === open.id) : undefined;
  const fail = (e: unknown) => setError(recipeErrorCopy(e instanceof RecipeRequestError ? e.status : "error"));

  const ask = (): RecipeAsk | null =>
    prefs ? { pantry: pantry.map((p) => p.name), cuisine, minutes, prefs: { diet: prefs.diet, spice: prefs.spice, servings: prefs.servings } } : null;

  const onAsk = () => {
    const a = ask();
    if (!a) return;
    setError(null);
    setOptions(null);
    askOptions.mutate(a, { onSuccess: setOptions, onError: fail });
  };

  const onPick = (o: RecipeOption) => {
    const a = ask();
    if (!a) return;
    setError(null);
    askRecipe.mutate({ ask: a, pick: o.title }, { onSuccess: (res) => setOpen(res), onError: fail });
  };

  const onSavePrefs = (p: RecipePrefs) =>
    savePrefs.mutate(
      { ...p, cookTrackableId: prefs?.cookTrackableId ?? null },
      { onSuccess: () => setEditingPrefs(false), onError: (e: Error) => Alert.alert("Couldn't save", e.message) },
    );

  const logCooked = (trackableId: string, s: SavedRecipe | undefined) => {
    complete.mutate(trackableId, {
      onSuccess: () => {
        if (s) markCooked.mutate({ id: s.id, cookedCount: s.cookedCount, today: today() });
      },
      onError: (e: Error) => Alert.alert("Couldn't log that", e.message),
    });
  };

  const onCooked = () => {
    if (!prefs || !open) return;
    const action = cookAction(prefs, trackablesQ.data ?? [], saved?.lastCookedOn ?? null, today());
    if (action.kind === "already_today") return;
    if (action.kind === "complete") return logCooked(action.trackableId, saved);
    Alert.alert(
      "Track cooking at home?",
      "This adds a 🍳 Cook at home habit. Every recipe you cook here counts toward it, with XP and coins like any habit.",
      [
        { text: "Not now", style: "cancel" },
        {
          text: "Add it",
          onPress: async () => {
            try {
              const habit = await createTrackable.mutateAsync(presetToFormValues(COOK_AT_HOME));
              await savePrefs.mutateAsync({ ...prefs, cookTrackableId: habit.id });
              logCooked(habit.id, saved);
            } catch (e) {
              Alert.alert("Couldn't add the habit", (e as Error).message);
            }
          },
        },
      ],
    );
  };

  const loading = prefsQ.isLoading || pantryQ.isLoading;
  const cookAgain = (savedQ.data ?? []).filter((s) => s.rating === 1);
  const asking = askOptions.isPending || askRecipe.isPending;

  return (
    <View style={styles.root}>
      <ScrollView ref={scroll} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          {open ? (
            <HardShadow style={styles.iconBtn} onPress={() => setOpen(null)} aria-label="Back to the pantry">
              <ArrowLeft size={18} strokeWidth={2.5} color={theme.color.ink} />
            </HardShadow>
          ) : null}
          <Text style={styles.title}>What can I cook?</Text>
          {prefs && !open ? (
            <HardShadow style={styles.iconBtn} onPress={() => setEditingPrefs((v) => !v)} aria-label="Recipe settings">
              <Settings2 size={18} strokeWidth={2.5} color={theme.color.ink} />
            </HardShadow>
          ) : null}
        </View>

        {loading ? (
          <ActivityIndicator style={{ marginTop: 20 }} />
        ) : !prefs || editingPrefs ? (
          <PrefsSheet initial={prefs} onSave={onSavePrefs} saving={savePrefs.isPending} />
        ) : open ? (
          <RecipeView
            recipe={open.recipe}
            rating={saved?.rating ?? 0}
            cookedToday={saved?.lastCookedOn === today()}
            busy={complete.isPending || createTrackable.isPending}
            onCooked={onCooked}
            onRate={(rating) => rate.mutate({ id: open.id, rating })}
          />
        ) : (
          <>
            <HardShadow style={r.card}>
              <Text style={r.h2}>In your kitchen</Text>
              <PantryChips
                items={pantry}
                onAdd={(items) => addItems.mutate(items)}
                onRemove={(id) => removeItem.mutate(id)}
                inputRef={pantryInput}
              />
            </HardShadow>

            <HardShadow style={r.card}>
              <Text style={r.h2}>Cuisine</Text>
              <ChoiceChips
                label="Cuisine"
                options={CUISINES.map((c) => ({ value: c.id, label: `${c.emoji} ${c.label}` }))}
                value={cuisine}
                onChange={setCuisine}
              />
              <Text style={r.h2}>Time</Text>
              <ChoiceChips
                label="Time"
                options={TIME_CAPS.map((m) => ({ value: m as TimeCap, label: `${m} min` }))}
                value={minutes}
                onChange={setMinutes}
              />
            </HardShadow>

            <HardShadow
              style={[r.button, (!pantry.length || asking) && r.buttonQuiet]}
              disabled={!pantry.length || asking}
              onPress={onAsk}
              haptic="medium"
            >
              <Text style={pantry.length && !asking ? r.buttonText : r.buttonQuietText}>
                {askOptions.isPending ? "Thinking…" : "Show me 3 dishes"}
              </Text>
            </HardShadow>

            {error ? <Text style={styles.error}>{error}</Text> : null}
            {askRecipe.isPending ? <ActivityIndicator /> : null}

            {options?.map((o) => <OptionCard key={o.title} option={o} onPick={() => onPick(o)} disabled={asking} />)}

            {cookAgain.length ? (
              <View style={{ gap: 10 }}>
                <Text style={styles.section}>Cook again</Text>
                {cookAgain.map((s) => (
                  <HardShadow key={s.id} style={r.card} onPress={() => setOpen({ id: s.id, recipe: s.recipe })}>
                    <Text style={r.h2}>{s.recipe.title}</Text>
                    <Text style={r.muted}>
                      ⏱ {s.recipe.minutes} min{s.cookedCount ? ` · cooked ${s.cookedCount}×` : ""}
                    </Text>
                  </HardShadow>
                ))}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.color.paper },
  scroll: { paddingHorizontal: 16, paddingTop: 54, paddingBottom: 40, gap: 14 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconBtn: {
    width: 36,
    height: 36,
    borderWidth: theme.border,
    borderColor: theme.color.ink,
    backgroundColor: "#fff",
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: theme.color.ink,
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 2,
  },
  title: { flex: 1, fontSize: 22, color: theme.color.ink, fontFamily: fonts.display700 },
  section: { fontSize: 15, color: theme.color.ink, fontFamily: fonts.mono700 },
  error: { fontSize: 14, color: theme.color.danger, fontFamily: fonts.display700, textAlign: "center" },
});
