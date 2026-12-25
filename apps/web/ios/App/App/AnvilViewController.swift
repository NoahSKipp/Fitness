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
            runTest(js)
        }
        #endif
    }

    #if DEBUG
    /// Waits for the page: the first start in a fresh simulator is slow.
    private func runTest(_ js: String) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
            let ready = "!!window.Capacitor && document.readyState === 'complete' && !!document.querySelector('#root > *')"
            self.webView?.evaluateJavaScript(ready) { result, _ in
                guard result as? Bool == true else { return self.runTest(js) }
                self.webView?.evaluateJavaScript(js + "; 0") { _, error in
                    if let error { print("Test script: \(error)") }
                }
            }
        }
    }
    #endif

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
