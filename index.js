import { Platform } from "react-native";

// The home-screen widget's headless task is Android-only. require(), not
// import: import statements are hoisted above this file's own top-level
// code, which would run expo-router's entry before the registration below.
// require() runs in textual order.
if (Platform.OS === "android") {
  const { registerWidgetTaskHandler } = require("react-native-android-widget");
  const { widgetTaskHandler } = require("./src/features/widget/taskHandler");
  registerWidgetTaskHandler(widgetTaskHandler);
}

// The web build (desktop view) shows alerts as browser dialogs.
if (Platform.OS === "web") require("./src/lib/web/installWebAlert").installWebAlert();

require("expo-router/entry");
