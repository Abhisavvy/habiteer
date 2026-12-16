import { Halftone } from "@/components/Halftone";
import { theme } from "@/constants/theme";

/**
 * The dotted comic paper behind a screen (PLAN-ui-consistency.md §5). Render
 * it as the first child of the screen's root view. `id` must be unique per
 * screen (it names the SVG pattern).
 */
export function PaperBackground({ id }: { id: string }) {
  return <Halftone color={theme.color.ink} opacity={0.1} id={id} />;
}
