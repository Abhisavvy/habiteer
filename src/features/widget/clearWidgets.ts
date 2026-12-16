import { requestWidgetUpdate } from "react-native-android-widget";
import { clearAllSnapshots } from "./storage";
import { ALL_WIDGET_NAMES, renderSignedOut } from "./taskHandler";

/**
 * Sign-out: deletes every widget snapshot, then redraws each widget type in
 * its empty "Open Habiteer" state, so the home screen stops showing the last
 * account's habits and money at once instead of at the next 30-minute update.
 */
export async function clearWidgets(): Promise<void> {
  await clearAllSnapshots();
  await Promise.all(
    ALL_WIDGET_NAMES.map((widgetName) =>
      requestWidgetUpdate({ widgetName, renderWidget: (info) => renderSignedOut(widgetName, info.height)! }),
    ),
  );
}
