import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useLocalSearchParams } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import Settings2 from "lucide-react-native/icons/settings-2";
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
import { toRecipePantry } from "@/features/recipes/groceries";
import type { CuisineId, Recipe, RecipeAsk, RecipeOption, RecipePrefs, TimeCap } from "@/features/recipes/types";
import {
  useAddPantryItems, useAskOptions, useAskRecipe, useForgetGrocery, useMarkCooked, usePantryQuery, useRateRecipe,
  useGroceryInboxQuery, useRecipePrefsQuery, useRemovePantryItem, useSaveGrocery, useSaveRecipePrefs, useSavedRecipesQuery,
  useSortGroceryLines, useUpdateGrocery,
} from "@/features/recipes/useRecipes";
import { Groceries } from "@/features/recipes/components/Groceries";
import { ZeptoInbox } from "@/features/recipes/components/ZeptoInbox";
import { ChoiceChips } from "@/features/recipes/components/ChoiceChips";
import { OptionCard } from "@/features/recipes/components/OptionCard";
import { PantryChips } from "@/features/recipes/components/PantryChips";
import { PrefsSheet } from "@/features/recipes/components/PrefsSheet";
import { RecipeView } from "@/features/recipes/components/RecipeView";
import { r } from "@/features/recipes/components/styles";
import { SCREEN_TITLE } from "@/constants/typography";
import { PaperBackground } from "@/components/PaperBackground";

/** The recipe being read: a fresh one from the model, or a saved one from "Cook again". */
type Open = { id: string; recipe: Recipe };
type Part = "groceries" | "cook";

/**
 * Food tab, in two parts. Groceries: what's in the kitchen, with amounts,
 * remembered after it runs out (PLAN-groceries.md). Cook: "What can I
 * cook?" — what's in stock, a cuisine and a time cap give three short
 * options; tapping one fetches the full recipe. "I cooked it" completes the
 * Cook at home habit through the normal completion path. The + opens
 * Groceries, ready to type. See PLAN-recipes.md.
 */
export default function Recipes() {
  const prefsQ = useRecipePrefsQuery();
  const pantryQ = usePantryQuery();
  const savedQ = useSavedRecipesQuery();
  const trackablesQ = useTrackablesQuery();
  const savePrefs = useSaveRecipePrefs();
  const addItems = useAddPantryItems();
  const removeItem = useRemovePantryItem();
  const saveGrocery = useSaveGrocery();
  const updateGrocery = useUpdateGrocery();
  const forgetGrocery = useForgetGrocery();
  const zeptoQ = useGroceryInboxQuery();
  const sortLines = useSortGroceryLines();
  const askOptions = useAskOptions();
  const askRecipe = useAskRecipe();
  const rate = useRateRecipe();
  const markCooked = useMarkCooked();
  const createTrackable = useCreateTrackable();
  const complete = useCompleteTrackable();

  const [part, setPart] = useState<Part>("groceries");
  // The Pantry widget's Cook button links here with mode=cook.
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  useEffect(() => {
    if (mode === "cook") setPart("cook");
  }, [mode]);
  const [editingPrefs, setEditingPrefs] = useState(false);
  const [cuisine, setCuisine] = useState<CuisineId>("north_indian");
  const [minutes, setMinutes] = useState<TimeCap>(30);
  const [options, setOptions] = useState<RecipeOption[] | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pantryInput = useRef<TextInput | null>(null);
  const groceryInput = useRef<TextInput | null>(null);
  const scroll = useRef<ScrollView | null>(null);

  // The footer +: Groceries, ready to type.
  const setAddHandler = useAddAction((s) => s.setHandler);
  useFocusEffect(
    useCallback(() => {
      return setAddHandler(() => {
        setOpen(null);
        setEditingPrefs(false);
        setPart("groceries");
        scroll.current?.scrollTo({ y: 0, animated: true });
        setTimeout(() => groceryInput.current?.focus(), 250);
      });
    }, [setAddHandler]),
  );

  const prefs = prefsQ.data ?? null;
  const groceries = pantryQ.data ?? [];
  const pantry = groceries.filter((g) => g.inStock);
  const saved: SavedRecipe | undefined = open ? savedQ.data?.find((s) => s.id === open.id) : undefined;
  const fail = (e: unknown) => setError(recipeErrorCopy(e instanceof RecipeRequestError ? e.status : "error"));

  const ask = (): RecipeAsk | null => {
    if (!prefs) return null;
    const sent = toRecipePantry(groceries);
    const amounts = Object.fromEntries(sent.filter((s) => s.amount).map((s) => [s.name, s.amount as string]));
    return {
      pantry: sent.map((s) => s.name),
      ...(Object.keys(amounts).length ? { amounts } : {}),
      cuisine,
      minutes,
      prefs: { diet: prefs.diet, spice: prefs.spice, servings: prefs.servings },
    };
  };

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
      <PaperBackground id="food-bg" />
      <ScrollView ref={scroll} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          {open ? (
            <HardShadow style={styles.iconBtn} onPress={() => setOpen(null)} aria-label="Back to the pantry">
              <ArrowLeft size={18} strokeWidth={2.5} color={theme.color.ink} />
            </HardShadow>
          ) : null}
          <Text style={styles.title}>Food</Text>
          {part === "cook" && prefs && !open ? (
            <HardShadow style={styles.iconBtn} onPress={() => setEditingPrefs((v) => !v)} aria-label="Recipe settings">
              <Settings2 size={18} strokeWidth={2.5} color={theme.color.ink} />
            </HardShadow>
          ) : null}
        </View>

        {!open ? (
          <ChoiceChips
            label="Food"
            options={[
              { value: "groceries" as Part, label: "🛒 Groceries" },
              { value: "cook" as Part, label: "🍳 Cook" },
            ]}
            value={part}
            onChange={setPart}
          />
        ) : null}

        {loading ? (
          <ActivityIndicator style={{ marginTop: 20 }} />
        ) : part === "groceries" && !open ? (
          <>
          <ZeptoInbox
            lines={zeptoQ.data ?? []}
            groceries={groceries}
            busy={sortLines.isPending}
            onSort={(items) => sortLines.mutate(items, { onError: (e: Error) => Alert.alert("Couldn't sort that", e.message) })}
          />
          <Groceries
            items={groceries}
            busy={saveGrocery.isPending}
            onSave={(g) => saveGrocery.mutate(g, { onError: (e: Error) => Alert.alert("Couldn't save that", e.message) })}
            onUpdate={(id, quantity, unit) => updateGrocery.mutate({ id, quantity, unit })}
            onRanOut={(id) => removeItem.mutate(id)}
            onForget={(id) => forgetGrocery.mutate(id)}
            inputRef={groceryInput}
          />
          </>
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
              <Text style={r.h2}>Cooking with</Text>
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
  title: { flex: 1, ...SCREEN_TITLE },
  section: { fontSize: 15, color: theme.color.ink, fontFamily: fonts.mono700 },
  error: { fontSize: 14, color: theme.color.danger, fontFamily: fonts.display700, textAlign: "center" },
});
