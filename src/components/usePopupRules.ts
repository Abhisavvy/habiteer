import { useContext, useEffect, useRef, useState } from "react";
import { BackHandler } from "react-native";
import { NavigationContext } from "@react-navigation/native";
import { useOverlays } from "@/features/navigation/overlays";

/**
 * The rules every pop-up and celebration follows. While `showing` on the
 * screen in view, the tab bar dims and takes no taps (useOverlays), and
 * Android's Back calls `onBack` instead of leaving the screen or the app.
 * Tabs stay mounted, so a pop-up left open on another tab changes nothing
 * here. Shared by Modal, LevelUpOverlay and RedeemSuccessOverlay.
 */
export function usePopupRules(showing: boolean, onBack: () => void): void {
  const pushOverlay = useOverlays((s) => s.push);
  const navigation = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => navigation?.isFocused() ?? true);
  useEffect(() => {
    if (!navigation) return;
    setFocused(navigation.isFocused());
    const offFocus = navigation.addListener("focus", () => setFocused(true));
    const offBlur = navigation.addListener("blur", () => setFocused(false));
    return () => {
      offFocus();
      offBlur();
    };
  }, [navigation]);

  useEffect(() => (showing && focused ? pushOverlay() : undefined), [showing, focused, pushOverlay]);

  // The latest onBack, without re-registering the listener on every render.
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (!showing || !focused) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      back.current();
      return true;
    });
    return () => sub.remove();
  }, [showing, focused]);
}
