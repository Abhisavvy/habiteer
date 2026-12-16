import { Tabs } from "expo-router";
import { BottomHUD } from "@/components/BottomHUD";
import { LifeWidgetSync, useLifeWidgetsPlaced, useWidgetSync } from "@/features/widget/useWidgetSync";

export default function TabsLayout() {
  useWidgetSync();
  const lifePlaced = useLifeWidgetsPlaced();

  return (
    <>
    <Tabs
      tabBar={(props) => <BottomHUD {...props} />}
      screenOptions={{
        headerShown: false,
        // Bottom-tabs' own default is an instant swap with no transition at
        // all; a deliberate cross-fade reads as "the app animates" instead.
        animation: "fade",
        transitionSpec: { animation: "timing", config: { duration: 250 } },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Today" }} />
      <Tabs.Screen name="money" options={{ title: "Money" }} />
      <Tabs.Screen name="recipes" options={{ title: "Food" }} />
      <Tabs.Screen name="groups" options={{ title: "Groups" }} />
    </Tabs>
    {/* Money and pantry widget data loads only when one of those widgets is placed. */}
    {lifePlaced && <LifeWidgetSync />}
    </>
  );
}
