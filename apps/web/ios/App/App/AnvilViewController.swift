import Capacitor
import UIKit
import UserNotifications

class AnvilViewController: CAPBridgeViewController, NotificationHandlerProtocol {
    override func capacitorDidLoad() {
        guard let bridge else { return }
        AppLinks.bridge = bridge
        bridge.notificationRouter.localNotificationHandler = self
        for plugin in [
            AppUpdaterPlugin(), HealthPlugin(), WorkoutNotificationPlugin(), SocialNotificationsPlugin(),
            ImageSharePlugin(), WidgetsPlugin(), SystemBarsPlugin(), HapticsPlugin(),
        ] as [CAPPlugin] {
            bridge.registerPluginInstance(plugin)
        }
        // The app draws its own pull to refresh
        webView?.scrollView.bounces = false
        webView?.allowsLinkPreview = false
        SystemBarsPlugin.apply(to: self, light: SystemBarsPlugin.savedLight)

        // Swiping in from the left edge does what the back button does on Android
        let swipe = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(swipedBack))
        swipe.edges = .left
        webView?.addGestureRecognizer(swipe)

        #if DEBUG
        // Lets the test run in the simulator drive the page (ios/scripts/smoke.sh)
        if let js = ProcessInfo.processInfo.environment["ANVIL_TEST_JS"] {
            DispatchQueue.main.asyncAfter(deadline: .now() + 8) { self.webView?.evaluateJavaScript(js) }
        }
        #endif
    }

    @objc private func swipedBack(_ gesture: UIScreenEdgePanGestureRecognizer) {
        guard gesture.state == .ended, gesture.translation(in: view).x > 60 else { return }
        webView?.evaluateJavaScript("window.__handleAnvilBack && window.__handleAnvilBack()")
    }

    // MARK: Notifications

    /// The open app shows its own rest alert and has its own list of notifications.
    func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions { [] }

    func didReceive(response: UNNotificationResponse) {
        let id = response.notification.request.identifier
        AppLinks.open(action: id == WorkoutActivity.restNotification ? "open_workout" : "open_notifications")
    }
}
