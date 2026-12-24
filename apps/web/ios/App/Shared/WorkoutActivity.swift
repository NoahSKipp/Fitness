import ActivityKit
import AppIntents
import Foundation
import UserNotifications

/// The running workout on the lock screen and in the Dynamic Island.
struct WorkoutAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var exercise: String
        var detail: String
        var restEndsAt: Date?
        var restTotalSeconds: Int
    }

    var title: String
    var startedAt: Date
}

@MainActor
enum WorkoutActivity {
    static let restNotification = "anvil_rest"
    private static var last: Task<Void, Never>?

    /// Runs one change after the other, so an older one can't overwrite a newer one.
    private static func enqueue(_ work: @escaping @MainActor () async -> Void) async {
        let previous = last
        let task = Task { @MainActor in
            await previous?.value
            await work()
        }
        last = task
        await task.value
    }

    private static func content(_ state: WorkoutAttributes.ContentState) -> ActivityContent<WorkoutAttributes.ContentState> {
        // Once it is stale the rest is over: the app itself may be asleep by then
        ActivityContent(state: state, staleDate: state.restEndsAt)
    }

    static func show(title: String, startedAt: Date, state: WorkoutAttributes.ContentState) async {
        await enqueue {
            await scheduleRestAlert(state)
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
            var current: Activity<WorkoutAttributes>?
            for activity in Activity<WorkoutAttributes>.activities {
                if current == nil, activity.activityState != .ended, activity.activityState != .dismissed,
                   abs(activity.attributes.startedAt.timeIntervalSince(startedAt)) < 1 {
                    current = activity
                } else {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
            }
            if let current {
                await current.update(content(state))
            } else {
                _ = try? Activity.request(attributes: WorkoutAttributes(title: title, startedAt: startedAt), content: content(state))
            }
        }
    }

    static func end() async {
        await enqueue {
            clearRestAlert()
            for activity in Activity<WorkoutAttributes>.activities {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }

    /// A button on the lock screen. The web part of the app may be asleep, so the change is made
    /// here at once and also kept for it.
    static func restAction(_ action: String) async {
        RestActions.add(action)
        await enqueue {
            for activity in Activity<WorkoutAttributes>.activities {
                var state = activity.content.state
                guard let end = state.restEndsAt, end > Date() else { continue }
                switch action {
                case "add15":
                    state.restEndsAt = end.addingTimeInterval(15)
                    state.restTotalSeconds += 15
                case "sub15":
                    let next = end.addingTimeInterval(-15)
                    state.restEndsAt = next > Date() ? next : nil
                default:
                    state.restEndsAt = nil
                }
                await scheduleRestAlert(state)
                await activity.update(content(state))
            }
        }
        NotificationCenter.default.post(name: RestActions.pending, object: nil)
    }

    private static func clearRestAlert() {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [restNotification])
        center.removeDeliveredNotifications(withIdentifiers: [restNotification])
    }

    private static func scheduleRestAlert(_ state: WorkoutAttributes.ContentState) async {
        clearRestAlert()
        guard let end = state.restEndsAt, end.timeIntervalSinceNow > 1 else { return }
        let alert = UNMutableNotificationContent()
        alert.title = "Rest over"
        alert.body = "\(state.exercise) · \(state.detail)"
        alert.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: end.timeIntervalSinceNow, repeats: false)
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: restNotification, content: alert, trigger: trigger))
    }
}

/// Lock screen buttons that the web part of the app has not seen yet.
enum RestActions {
    static let pending = Notification.Name("anvilRestActionPending")
    private static let key = "rest_actions"

    static func add(_ action: String) {
        AnvilStore.defaults.set((AnvilStore.defaults.stringArray(forKey: key) ?? []) + [action], forKey: key)
    }

    static func drain() -> [String] {
        let actions = AnvilStore.defaults.stringArray(forKey: key) ?? []
        AnvilStore.defaults.removeObject(forKey: key)
        return actions
    }
}

@available(iOS 17.0, *)
struct RestActionIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Change rest timer"
    static var isDiscoverable = false

    @Parameter(title: "Action") var action: String

    init() {}

    init(_ action: String) {
        self.action = action
    }

    func perform() async throws -> some IntentResult {
        await WorkoutActivity.restAction(action)
        return .result()
    }
}
