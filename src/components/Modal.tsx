import { createContext, useContext, useEffect, useRef, useState } from "react";
import { NavigationContext } from "@react-navigation/native";
import type { ReactNode } from "react";
import { View, Text, Pressable, Animated, StyleSheet, ScrollView, useWindowDimensions, BackHandler } from "react-native";
import { HardShadow, type HapticKind } from "@/components/HardShadow";
import { theme } from "@/constants/theme";
import { fonts } from "@/constants/fonts";
import { getReduceMotionCached } from "@/hooks/useReduceMotion";
import { useOverlays } from "@/features/navigation/overlays";
import { exitGate } from "@/features/navigation/exitGate";

const SCRIM_FADE_MS = 220;
const CARD_SPRING = { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 220, mass: 0.9 };
const EXIT_MS = 180;
/** The backdrop behind every pop-up; the tab bar uses it too while one is open. */
export const SCRIM_TINT = "rgba(26,21,35,0.72)";
/** Share of the window a form sheet may fill before it scrolls. */
const SHEET_MAX_SHARE = 0.88;

// Most concrete modals are conditionally MOUNTED by their parent (`{x &&
// <FooModal visible .../>}`, e.g. DeleteConfirmModal/RedeemConfirmModal) —
// there's no `visible: true -> false` prop transition to animate on close,
// the parent just unmounts the whole tree the instant a button's onPress
// fires. A couple (SignOutConfirmModal, StreakFreezeExplainerModal) instead
// stay always-mounted and toggle `visible` on the same instance. This
// context lets `ModalButton` (and the scrim's tap-to-dismiss) run the shared
// exit animation FIRST and only THEN invoke the real onPress/onRequestClose
// — the callback that actually triggers the close, either way — without any
// of the 6 concrete modals or their screens needing to know this exists.
const ModalExitContext = createContext<((cb: () => void) => void) | null>(null);

/**
 * Shared modal shell — ink scrim + bordered/shadowed card — replacing
 * scattered Alert.alert() calls. Compose with ModalButton and whatever
 * icon/title/body markup the specific confirmation needs; the shell only
 * owns the scrim, card frame, and dismiss-on-scrim-tap behavior.
 *
 * Animates in (scrim fade + card slide-up/spring) on mount and animates out
 * (via `ModalExitContext`) before any close/confirm actually fires — both
 * skipped under the OS reduce-motion setting, which snaps straight to the
 * final state either way.
 */
export function Modal({
  visible,
  onRequestClose,
  children,
  variant = "dialog",
}: {
  visible: boolean;
  onRequestClose: () => void;
  children: ReactNode;
  /**
   * `dialog` (default) is the small centred confirmation card every existing
   * modal uses. `sheet` is for the add/edit FORMS: wider, height-capped, and it
   * scrolls internally so a long form can't overflow the screen.
   *
   * The forms used to be inline blocks inside their screen's own ScrollView, so
   * they opened *below* the existing content — the more habits or rewards you
   * had, the further off-screen the form appeared. Routing them through the same
   * shell as everything else fixes that and means one scrim and one
   * enter/exit animation for the whole app rather than two implementations.
   */
  variant?: "dialog" | "sheet";
}) {
  const reduceMotion = getReduceMotionCached();
  // The sheet's height cap in pixels. A "%" maxHeight resolves against the
  // auto-height wrapper above it, which cut short forms off mid-button
  // (New reward's Cancel/Add, seen on a phone 16 Dec).
  const sheetMaxHeight = Math.round(useWindowDimensions().height * SHEET_MAX_SHARE);
  const pushOverlay = useOverlays((s) => s.push);
  const scrimAnim = useRef(new Animated.Value(0)).current;
  const cardAnim = useRef(new Animated.Value(0)).current;
  // Most of the 6 concrete modals are conditionally MOUNTED (`{x && <Foo
  // visible .../>}`), so `visible` is a constant `true` for this instance's
  // whole life. Two (SignOutConfirmModal, StreakFreezeExplainerModal) stay
  // always-mounted and toggle `visible` on the same instance instead — this
  // has to handle both: `closed` inits from the CURRENT `visible` so an
  // already-open always-mounted modal doesn't flash hidden-then-shown, and
  // the effect below resets it (and replays the entrance) on every
  // false->true transition, not just first mount.
  const [closed, setClosed] = useState(!visible);
  // One action per opening: a second tap during the exit animation is ignored.
  const gate = useRef(exitGate()).current;

  useEffect(() => {
    if (!visible) return;
    gate.reset();
    setClosed(false);
    if (reduceMotion !== false) {
      scrimAnim.setValue(1);
      cardAnim.setValue(1);
      return;
    }
    scrimAnim.setValue(0);
    cardAnim.setValue(0);
    Animated.timing(scrimAnim, { toValue: 1, duration: SCRIM_FADE_MS, useNativeDriver: true }).start();
    Animated.spring(cardAnim, CARD_SPRING).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const animateOutThenCall = (cb: () => void) => {
    if (!gate.pass()) return;
    if (reduceMotion !== false) {
      cb();
      return;
    }
    Animated.parallel([
      Animated.timing(scrimAnim, { toValue: 0, duration: EXIT_MS, useNativeDriver: true }),
      Animated.timing(cardAnim, { toValue: 0, duration: EXIT_MS, useNativeDriver: true }),
    ]).start(() => {
      // Guards against the parent unmounting mid-animation for some other
      // reason (e.g. navigating away) and this callback firing on a gone tree.
      setClosed(true);
      cb();
    });
  };

  // Whether this pop-up's screen is the one on show. Tabs stay mounted, so a
  // pop-up left open on another tab must not dim this tab's bar.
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

  // Tell the tab bar a pop-up is showing here, so it dims and stops taking
  // taps (it lives outside the screen, where this backdrop can't reach).
  const showing = visible && !closed;
  useEffect(() => (showing && focused ? pushOverlay() : undefined), [showing, focused, pushOverlay]);

  // Android's back button closes the pop-up, rather than leaving the screen
  // with the pop-up still open behind it.
  useEffect(() => {
    if (!showing || !focused) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      animateOutThenCall(onRequestClose);
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showing, focused, onRequestClose]);

  if (!visible || closed) return null;

  return (
    <ModalExitContext.Provider value={animateOutThenCall}>
      <View style={styles.scrim}>
        <Animated.View style={[StyleSheet.absoluteFillObject, styles.scrimTint, { opacity: scrimAnim }]} />
        <Pressable style={StyleSheet.absoluteFillObject} onPress={() => animateOutThenCall(onRequestClose)} />
        <Animated.View
          style={{
            width: "100%",
            alignItems: "center",
            opacity: cardAnim,
            transform: [{ translateY: cardAnim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
          }}
        >
          {variant === "sheet" ? (
            // The sheet IS the card. Each form's own inner box keeps only its
            // padding and gap (see each panel's `panel` style) — its border,
            // background and shadow moved here, because a form's header row and
            // its Cancel/Save row sit OUTSIDE that inner box. Inline on the
            // paper background that read fine; over a scrim it left the primary
            // action floating outside the card. One card around the whole form
            // is the only arrangement where every part belongs to it.
            //
            // `bounces={false}` so a short form doesn't rubber-band, which reads
            // as the card being loose.
            <View style={[styles.sheet, { maxHeight: sheetMaxHeight }]}>
              {/* No onStartShouldSetResponder here. A View claiming the
                  responder on touch-start swallows drags before the ScrollView
                  sees them, which made scrolling feel unreliable. It also isn't
                  needed: this renders after the scrim's Pressable and sits on
                  top of it, so taps on the form never reach the scrim.
                  The scroll indicator stays VISIBLE — with a height-capped card
                  there is otherwise nothing telling you there is more form
                  below the fold. */}
              <ScrollView
                contentContainerStyle={styles.sheetContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
              >
                {children}
              </ScrollView>
            </View>
          ) : (
            <HardShadow style={styles.card} onPress={(e) => e.stopPropagation()} haptic="none">
              {children}
            </HardShadow>
          )}
        </Animated.View>
      </View>
    </ModalExitContext.Provider>
  );
}

/**
 * The header every form sheet opens with (PLAN-ui-consistency.md §6): its
 * title in the comic font, and a ✕ that closes it.
 */
export function SheetHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={styles.sheetHeader}>
      <Text style={styles.sheetTitle} numberOfLines={1}>{title}</Text>
      <Pressable style={styles.sheetClose} onPress={onClose} aria-label="Close" hitSlop={8}>
        <Text style={styles.sheetCloseText}>✕</Text>
      </Pressable>
    </View>
  );
}

export function ModalIcon({ emoji, badge }: { emoji: string; badge?: { shape: "circle" | "rounded"; bg: string } }) {
  if (!badge) return <Text style={styles.bareIcon}>{emoji}</Text>;
  return (
    <View
      style={[styles.iconBadge, { backgroundColor: badge.bg, borderRadius: badge.shape === "circle" ? 26 : 13 }]}
    >
      <Text style={styles.badgeIconText}>{emoji}</Text>
    </View>
  );
}

export function ModalTitle({ children, color }: { children: ReactNode; color?: string }) {
  return <Text style={[styles.title, color ? { color } : null]}>{children}</Text>;
}

export function ModalBody({ children }: { children: ReactNode }) {
  return <Text style={styles.body}>{children}</Text>;
}

export function ModalActions({ children }: { children: ReactNode }) {
  return <View style={styles.actions}>{children}</View>;
}

// Color-coded action buttons (mock 05). Colored fills carry white text; the
// cancel/keep button is a plain surface chip with ink text.
const VARIANT_STYLE = {
  cancel: { backgroundColor: theme.color.surface, color: theme.color.ink, shadowColor: theme.color.ink },
  fire: { backgroundColor: theme.color.danger, color: theme.on.danger, shadowColor: theme.color.ink },
  jade: { backgroundColor: theme.color.success, color: theme.on.success, shadowColor: theme.color.ink },
  violet: { backgroundColor: theme.color.hero, color: theme.on.hero, shadowColor: theme.color.ink },
  info: { backgroundColor: theme.color.info, color: theme.on.info, shadowColor: theme.color.ink },
  ink: { backgroundColor: theme.color.ink, color: theme.color.paper, shadowColor: theme.color.ink },
} as const;

// A variant that commits to a real action (redeem, delete, sign out) gets a
// weightier MEDIUM haptic; one that just dismisses or acknowledges (cancel,
// "got it", "keep earning") stays at HardShadow's LIGHT default.
const VARIANT_HAPTIC: Record<keyof typeof VARIANT_STYLE, HapticKind> = {
  cancel: "light",
  fire: "medium",
  jade: "medium",
  violet: "light",
  info: "light",
  ink: "medium",
};

export function ModalButton({
  label,
  onPress,
  variant,
  full,
  disabled,
}: {
  label: string;
  onPress: () => void;
  variant: keyof typeof VARIANT_STYLE;
  /** Single-button confirmations (insufficient-funds, streak-freeze) span the full card width instead of sharing a row. */
  full?: boolean;
  /** Blocks the press AND the exit animation — a disabled confirm must not
   * close the modal, or the action reads as having been accepted. */
  disabled?: boolean;
}) {
  const v = VARIANT_STYLE[variant];
  const requestExit = useContext(ModalExitContext);
  return (
    <HardShadow
      style={[
        styles.button,
        !full && { flex: 1 },
        { backgroundColor: v.backgroundColor, shadowColor: v.shadowColor },
        disabled && styles.buttonDisabled,
      ]}
      onPress={disabled ? undefined : () => (requestExit ? requestExit(onPress) : onPress())}
      disabled={disabled}
      haptic={VARIANT_HAPTIC[variant]}
    >
      <Text style={[styles.buttonText, { color: v.color }]}>{label}</Text>
    </HardShadow>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    zIndex: 50,
  },
  scrimTint: { backgroundColor: SCRIM_TINT },
  card: {
    width: "100%",
    maxWidth: 320,
    backgroundColor: theme.color.surface,
    borderWidth: theme.border,
    borderColor: theme.color.ink,
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    gap: 6,
    shadowColor: theme.color.ink,
    shadowOffset: { width: 5, height: 5 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 5,
  },
  /** The height cap (set inline from the window) is what stops a tall form
   *  running off the top and bottom of the screen. */
  sheet: {
    width: "100%",
    maxWidth: 460,
    backgroundColor: theme.color.surface,
    borderWidth: theme.border,
    borderColor: theme.color.ink,
    borderRadius: 16,
    shadowColor: theme.color.ink,
    shadowOffset: { width: 5, height: 5 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 5,
  },
  sheetContent: { padding: 18, gap: 14 },
  sheetHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  sheetTitle: { flexShrink: 1, fontSize: 24, color: theme.color.ink, fontFamily: fonts.heading, letterSpacing: 0.5, textTransform: "uppercase" },
  sheetClose: {
    width: 34,
    height: 34,
    borderWidth: 2.5,
    borderColor: theme.color.ink,
    backgroundColor: "#fff",
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetCloseText: { fontWeight: "700", fontSize: 16, color: theme.color.ink, fontFamily: fonts.display700 },
  bareIcon: { fontSize: 40 },
  iconBadge: {
    width: 52,
    height: 52,
    borderWidth: theme.border,
    borderColor: theme.color.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeIconText: { fontSize: 24 },
  title: { fontWeight: "800", fontSize: 19, color: theme.color.ink, marginTop: 6, fontFamily: fonts.display700, textAlign: "center" },
  body: { fontSize: 13, lineHeight: 19.5, color: "rgba(26,21,35,0.65)", textAlign: "center" },
  actions: { flexDirection: "row", gap: 10, marginTop: 12, width: "100%" },
  button: {
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: theme.border,
    borderColor: theme.color.ink,
    borderRadius: 11,
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 3,
  },
  buttonText: { fontWeight: "700", fontSize: 14, fontFamily: fonts.display700 },
  buttonDisabled: { opacity: 0.45 },
});
