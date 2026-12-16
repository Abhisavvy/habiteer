import { Alert, Platform } from "react-native";
import { theme } from "@/constants/theme";
import { runAlert, type AlertButton } from "./webAlert";

/**
 * Web build (desktop view) setup. React Native's Alert.alert does nothing on
 * the web, so it goes to browser dialogs. The page around the phone-width
 * column takes the app's ink colour.
 */
export function installWebAlert(): void {
  if (Platform.OS !== "web") return;
  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => runAlert(window, title, message, buttons);
  document.documentElement.style.backgroundColor = theme.color.ink;
  document.body.style.backgroundColor = theme.color.ink;
}
