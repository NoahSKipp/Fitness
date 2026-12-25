#!/bin/bash
# Starts the debug build in a simulator, drives it a little and takes screenshots.
# Usage: smoke.sh <App.app> <screenshot folder>
set -euo pipefail
APP="$1"; OUT="$2"; ID=com.anvil.app
mkdir -p "$OUT"
DEVICE=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
found = [d["udid"] for k, v in json.load(sys.stdin)["devices"].items() if "iOS-26" in k for d in v if d["name"] == "iPhone 17 Pro"]
print(found[-1])')
xcrun simctl boot "$DEVICE"
xcrun simctl bootstatus "$DEVICE" -b >/dev/null
xcrun simctl install "$DEVICE" "$APP"
HERE="$(cd "$(dirname "$0")" && pwd)"
shot() { xcrun simctl io "$DEVICE" screenshot "$OUT/$1.png" >/dev/null 2>&1; }
running() { xcrun simctl spawn "$DEVICE" launchctl list | grep "UIKitApplication:$ID" >/dev/null || { echo "::error::The app is not running ($1)"; exit 1; }; }

# Calls every native part once; the results come back through the title of the page
read -r -d '' JS <<'EOF' || true
(async () => {
  const call = (p, m, o) => Promise.race([
    window.Capacitor.nativePromise(p, m, o || {}).then((r) => p + "." + m + " ok " + JSON.stringify(r), (e) => p + "." + m + " FAILED " + (e && e.message)),
    new Promise((r) => setTimeout(() => r(p + "." + m + " NO ANSWER"), 8000)),
  ]);
  const day = new Date().toISOString().slice(0, 10), now = Date.now();
  const out = [
    await call("AppUpdater", "getAppInfo"), await call("AppUpdater", "getPendingAuthCallback"), await call("AppUpdater", "installedStores"),
    await call("HealthConnect", "isAvailable"), await call("HealthConnect", "checkPermissions"),
    await call("HealthConnect", "readDailySummary", { days: 2 }), await call("HealthConnect", "readExerciseSessions", { days: 2 }),
    await call("SocialNotifications", "status"), await call("ImageShare", "targets"), await call("AnvilHaptics", "play", { kind: "tap" }),
    await call("AnvilSystemBars", "setTheme", { light: false }),
    await call("AnvilWidgets", "syncWidgetData", { json: JSON.stringify({ apiBaseUrl: "http://127.0.0.1:9", authToken: "test", weightUnit: "kg", waterUnit: "ml",
      calendar: { year: new Date().getFullYear(), month: new Date().getMonth() + 1, workoutDays: [1, 3, 6], workoutCount: 3, totalDurationSeconds: 9000, totalVolumeKg: 12000, streakDays: 2 },
      nutrition: { date: day, dayType: "training", calories: 900, caloriesTarget: 2400, protein: 60, proteinTarget: 160, carbs: 90, carbsTarget: 260, fat: 30, fatTarget: 75, waterMl: 750, waterTargetMl: 2500 } }) }),
    await call("AnvilWidgets", "getWidgetStatus"), await call("AnvilWidgets", "getPendingWidgetAction"), await call("WorkoutNotification", "drain"),
    await call("WorkoutNotification", "show", { workoutTitle: "Push day", exercise: "Bench Press (Barbell)", detail: "Set 3 of 4 · 80 kg × 8", restEndsAt: now + 110000, restTotalSeconds: 120, imageUrl: "", workoutStartedAt: now - 1500000 }),
    "secure=" + window.isSecureContext + " subtle=" + !!crypto.subtle + " uuid=" + !!crypto.randomUUID,
  ];
  await call("ImageShare", "share", { base64: btoa(unescape(encodeURIComponent(out.join("\n")))), filename: "smoke.txt" });
})();
EOF
# Small copies go into the log, for whoever can't open the artifact
preview() {
  for f in "$OUT"/*.png; do
    sips -s format jpeg -s formatOptions 60 -Z 900 "$f" --out "$RUNNER_TEMP/p.jpg" >/dev/null
    echo "PREVIEW $(basename "$f" .png) $(base64 < "$RUNNER_TEMP/p.jpg" | tr -d '\n')"
  done
}
trap preview EXIT

SDK=$(xcrun --sdk iphonesimulator --show-sdk-path)
if xcrun --sdk iphonesimulator swiftc -parse-as-library -D WIDGET_PREVIEW -target arm64-apple-ios17.0-simulator -sdk "$SDK" \
  "$HERE"/preview.swift "$HERE"/../App/Shared/*.swift "$HERE"/../App/Widgets/*.swift -o "$RUNNER_TEMP/preview"; then
  xcrun simctl spawn "$DEVICE" "$RUNNER_TEMP/preview" "$OUT" || echo "::warning::The widgets could not be drawn"
else
  echo "::warning::The widget pictures did not compile"
fi

SIMCTL_CHILD_ANVIL_TEST_JS="$JS" xcrun simctl launch --stdout="$OUT/app.log" --stderr="$OUT/app-errors.log" "$DEVICE" "$ID"
sleep 20; shot 1-start; running "after start"
CONTAINER=$(xcrun simctl get_app_container "$DEVICE" "$ID" data)
RESULT=""
for _ in $(seq 1 60); do
  RESULT=$(find "$CONTAINER/tmp" -name smoke.txt | head -1)
  [ -n "$RESULT" ] && break
  sleep 3
done
sleep 3; shot 2-share-sheet
if [ -z "$RESULT" ]; then
  echo "::error::The page never answered"; tail -c 6000 "$OUT/app.log" "$OUT/app-errors.log" || true; exit 1
fi
cat "$RESULT"; echo
cp "$RESULT" "$OUT/results.txt"
running "after the calls"
# Another app in front: the Dynamic Island shows the workout
xcrun simctl launch "$DEVICE" com.apple.Preferences; sleep 4; shot 3-dynamic-island
# A widget link brings the app back
xcrun simctl openurl "$DEVICE" "anvil://widget/open_nutrition" || true; sleep 4; shot 4-widget-link
running "after the widget link"
! grep -E "FAILED|NO ANSWER" "$RESULT"
