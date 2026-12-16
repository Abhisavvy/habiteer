import type { TextStyle } from "react-native";
import { theme } from "./theme";
import { fonts } from "./fonts";

/**
 * Shared text styles (PLAN-ui-consistency.md). One source per role, so a new
 * screen can't drift from the redesign's look.
 */

/** Every screen's title: the comic heading font, in capitals. */
export const SCREEN_TITLE: TextStyle = {
  fontSize: 26,
  color: theme.color.ink,
  letterSpacing: 0.5,
  fontFamily: fonts.heading,
  textTransform: "uppercase",
};

/** A card's heading. The typewriter font is kept for numbers. */
export const CARD_TITLE: TextStyle = { fontSize: 17, color: theme.color.ink, fontFamily: fonts.display700 };

/** Small capital labels above a value or a section ("IN YOUR BANK"). */
export const SECTION_LABEL: TextStyle = {
  fontSize: 11,
  color: "rgba(36,27,51,0.6)",
  fontFamily: fonts.display700,
  letterSpacing: 1,
  textTransform: "uppercase",
};
