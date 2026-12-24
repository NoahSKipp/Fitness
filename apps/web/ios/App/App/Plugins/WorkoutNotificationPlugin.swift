import Capacitor
import UserNotifications

/// The running workout outside the app: a Live Activity, and an alert once the rest is over.
@objc(WorkoutNotificationPlugin)
class WorkoutNotificationPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "WorkoutNotificationPlugin"
    let jsName = "WorkoutNotification"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drain", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ensurePermission", returnType: CAPPluginReturnPromise),
    ]

    override func load() {
        NotificationCenter.default.addObserver(forName: RestActions.pending, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("restActionPending", data: [:])
        }
    }

    @objc func show(_ call: CAPPluginCall) {
        let title = call.getString("workoutTitle") ?? "Workout"
        let started = call.getDouble("workoutStartedAt") ?? 0
        let ends = call.getDouble("restEndsAt") ?? 0
        let state = WorkoutAttributes.ContentState(
            exercise: call.getString("exercise") ?? "",
            detail: call.getString("detail") ?? "",
            restEndsAt: ends > 0 ? Date(timeIntervalSince1970: ends / 1000) : nil,
            restTotalSeconds: call.getInt("restTotalSeconds") ?? 0
        )
        Task { @MainActor in
            await WorkoutActivity.show(title: title, startedAt: started > 0 ? Date(timeIntervalSince1970: started / 1000) : Date(), state: state)
            call.resolve()
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        Task { @MainActor in
            await WorkoutActivity.end()
            _ = RestActions.drain()
            call.resolve()
        }
    }

    @objc func drain(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["actions": RestActions.drain()]) }
    }

    @objc func ensurePermission(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
            call.resolve(["granted": granted])
        }
    }
}
