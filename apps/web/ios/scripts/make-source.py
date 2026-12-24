"""Writes the update list (altstore.json) that SideStore and AltStore read for the iPhone app.

Usage: make-source.py <App.app> <ipa file> <download url> <output file>
"""
import datetime
import json
import os
import plistlib
import sys

app, ipa, url, out = sys.argv[1:]
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
repo = "https://github.com/NoahSKipp/Fitness"
raw = "https://raw.githubusercontent.com/NoahSKipp/Fitness/main"


def plist(path):
    with open(path, "rb") as f:
        return plistlib.load(f)


info = plist(os.path.join(app, "Info.plist"))
widgets = plist(os.path.join(app, "PlugIns", "AnvilWidgets.appex", "Info.plist"))
entitlements = {**plist(f"{here}/App/App/App.entitlements"), **plist(f"{here}/App/Widgets/Widgets.entitlements")}
# The stores compare these with what is in the app and warn about anything not listed
privacy = {k: v for k, v in {**widgets, **info}.items() if k.endswith("UsageDescription")}

source = {
    "name": "Anvil",
    "identifier": "com.anvil.app.source",
    "subtitle": "Strength training and nutrition",
    "iconURL": f"{raw}/apps/web/public/icons/icon-512.png",
    "website": repo,
    "tintColor": "#FF6A3D",
    "apps": [
        {
            "name": "Anvil",
            "bundleIdentifier": info["CFBundleIdentifier"],
            "developerName": "Anvil",
            "subtitle": "Strength training and nutrition",
            "localizedDescription": "Log workouts and meals on your own Anvil server. "
            "Rest timer on the lock screen, home screen widgets and Apple Health.",
            "iconURL": f"{raw}/apps/web/public/icons/icon-512.png",
            "tintColor": "#FF6A3D",
            "category": "lifestyle",
            "versions": [
                {
                    "version": info["CFBundleShortVersionString"],
                    "buildVersion": info["CFBundleVersion"],
                    "date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "localizedDescription": f"{repo}/releases/tag/v{info['CFBundleShortVersionString']}",
                    "downloadURL": url,
                    "size": os.path.getsize(ipa),
                    "minOSVersion": info["MinimumOSVersion"],
                }
            ],
            "appPermissions": {"entitlements": sorted(entitlements), "privacy": privacy},
        }
    ],
    "news": [],
}
with open(out, "w") as f:
    json.dump(source, f, indent=2)
