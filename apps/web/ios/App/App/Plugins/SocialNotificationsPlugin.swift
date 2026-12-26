import BackgroundTasks
import Capacitor
import UIKit
import UserNotifications

/// Asks the server for new follows, likes and comments. iOS decides how often this may run in the
/// background; it needs no push service.
enum SocialNotifier {
    private static let task = "com.anvil.app.social"
    private static let prefix = "anvil_social:"
    private static let enabledKey = "social_enabled"
    private static let lastKey = "social_last_created_at"

    static var enabled: Bool {
        get { UserDefaults.standard.bool(forKey: enabledKey) }
        set { UserDefaults.standard.set(newValue, forKey: enabledKey) }
    }

    static func registerBackgroundCheck() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: nil) { bgTask in
            scheduleBackgroundCheck()
            let work = Task {
                await check()
                bgTask.setTaskCompleted(success: !Task.isCancelled)
            }
            bgTask.expirationHandler = { work.cancel() }
        }
    }

    static func scheduleBackgroundCheck() {
        guard enabled else { return }
        let request = BGAppRefreshTaskRequest(identifier: task)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    static func stop() {
        enabled = false
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: task)
        clearShown()
        UserDefaults.standard.removeObject(forKey: lastKey)
    }

    static func allowed() async -> Bool {
        let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        return status == .authorized || status == .provisional || status == .ephemeral
    }

    static func check() async {
        let snapshot = AnvilStore.load()
        guard enabled, await allowed(),
              let list = await AnvilStore.get("/api/v1/notifications?unread=true&limit=20", snapshot)?["notifications"] as? [[String: Any]],
              // Signed out while the request was running
              enabled, AnvilStore.load().authToken == snapshot.authToken else { return }

        // Both are UTC timestamps in the same format, so they sort as text
        let format = ISO8601DateFormatter()
        format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let after = max(UserDefaults.standard.string(forKey: lastKey) ?? "", format.string(from: Date(timeIntervalSinceNow: -2 * 86400)))
        let fresh = list
            .compactMap { item in (item["created_at"] as? String).map { ($0, item) } }
            .filter { $0.0 > after }
            .sorted { $0.0 < $1.0 }
        for (_, item) in fresh {
            guard let id = item["id"], let (title, text) = describe(item) else { continue }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = text
            content.sound = .default
            content.threadIdentifier = "anvil_social"
            try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "\(prefix)\(id)", content: content, trigger: nil))
        }
        if let newest = fresh.last?.0 { UserDefaults.standard.set(newest, forKey: lastKey) }
    }

    private static func describe(_ item: [String: Any]) -> (String, String)? {
        let given = (item["actor"] as? [String: Any])?["display_name"] as? String ?? ""
        let name = given.isEmpty ? "Someone" : given
        let post = (item["post"] as? [String: Any])?["title"] as? String ?? ""
        let challenge = (item["challenge"] as? [String: Any])?["title"] as? String ?? ""
        let place = Int(AnvilStore.number(item["place"]))
        switch item["type"] as? String {
        case "like": return ("\(name) liked your workout", post)
        case "comment": return ("\(name) commented on \(post)", item["comment"] as? String ?? "")
        case "comment_like": return ("\(name) liked your comment", item["comment"] as? String ?? "")
        case "comment_reply": return ("\(name) answered you on \(post)", item["comment"] as? String ?? "")
        case "follow": return ("\(name) follows you", "Tap to see who it is")
        case "follow_request": return ("\(name) wants to follow you", "Tap to approve or decline")
        case "follow_accepted": return ("\(name) accepted your request", "You now see their workouts in your feed")
        case "challenge_invite": return ("\(name) invites you to a challenge", challenge)
        case "challenge_result":
            return place == 1
                ? ("You won \(challenge)", "First place. Tap to see the standings")
                : ("\(challenge) is over", "You finished in place \(place)")
        case "year_review": return ("Your \(Int(AnvilStore.number(item["year"]))) in iron is ready", "Tap to look back on your year")
        default: return nil
        }
    }

    /// Removes what is still on the lock screen, once it was read in the app.
    static func clearShown() {
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { shown in
            center.removeDeliveredNotifications(withIdentifiers: shown.map(\.request.identifier).filter { $0.hasPrefix(prefix) })
        }
    }
}

@objc(SocialNotificationsPlugin)
class SocialNotificationsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SocialNotificationsPlugin"
    let jsName = "SocialNotifications"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "enable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearShown", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
    ]

    @objc func enable(_ call: CAPPluginCall) {
        SocialNotifier.enabled = true
        status(call)
    }

    @objc func disable(_ call: CAPPluginCall) {
        SocialNotifier.stop()
        call.resolve()
    }

    @objc func clearShown(_ call: CAPPluginCall) {
        SocialNotifier.clearShown()
        call.resolve()
    }

    @objc func status(_ call: CAPPluginCall) {
        Task { call.resolve(["allowed": await SocialNotifier.allowed()]) }
    }

    @objc func requestPermission(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
            call.resolve(["allowed": granted])
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openNotificationSettingsURLString) else { return call.reject("Could not open the settings") }
            UIApplication.shared.open(url)
            call.resolve()
        }
    }
}
