import Capacitor
import WidgetKit

@objc(WidgetsPlugin)
class WidgetsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "WidgetsPlugin"
    let jsName = "AnvilWidgets"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "syncWidgetData", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearWidgetData", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getWidgetStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPinWidget", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPendingWidgetAction", returnType: CAPPluginReturnPromise),
    ]

    @objc func syncWidgetData(_ call: CAPPluginCall) {
        do {
            var next = try JSONDecoder().decode(Snapshot.self, from: Data((call.getString("json") ?? "").utf8))
            let old = AnvilStore.load()
            // What could not be loaded this time stays, unless someone else signed in
            if old.authToken == next.authToken {
                next.nutrition = next.nutrition ?? old.nutrition
                next.calendar = next.calendar ?? old.calendar
            }
            AnvilStore.save(next)
            WidgetCenter.shared.reloadAllTimelines()
            call.resolve(["ok": true])
        } catch {
            call.reject("Failed to sync widget data: \(error.localizedDescription)")
        }
    }

    @objc func clearWidgetData(_ call: CAPPluginCall) {
        AnvilStore.clear()
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve(["ok": true])
    }

    @objc func getWidgetStatus(_ call: CAPPluginCall) {
        WidgetCenter.shared.getCurrentConfigurations { result in
            let kinds = ((try? result.get()) ?? []).map(\.kind)
            let count = { (kind: String) in kinds.filter { $0 == kind }.count }
            call.resolve([
                "pinSupported": false,
                "available": Signing.appGroup != nil,
                "calendarCount": count("calendar"),
                "nutritionCount": count("nutrition"),
                "quickActionsCount": count("quick_actions"),
                "lastUpdatedMs": AnvilStore.load().lastUpdatedMs ?? 0,
            ])
        }
    }

    /// iOS has no way to add a widget from inside an app.
    @objc func requestPinWidget(_ call: CAPPluginCall) {
        call.resolve(["supported": false, "requested": false])
    }

    @objc func getPendingWidgetAction(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["action": AppLinks.takeAction() ?? NSNull()]) }
    }
}
