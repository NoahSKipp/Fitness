import Capacitor
import UIKit

/// Keeps the status bar and the area behind the page in step with the light or dark look.
@objc(SystemBarsPlugin)
class SystemBarsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SystemBarsPlugin"
    let jsName = "AnvilSystemBars"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "setTheme", returnType: CAPPluginReturnPromise)]
    private static let key = "light_theme"

    static var savedLight: Bool { UserDefaults.standard.bool(forKey: key) }

    static func apply(to controller: CAPBridgeViewController, light: Bool) {
        let background = light
            ? UIColor(red: 0xEE / 255, green: 0xF0 / 255, blue: 0xEC / 255, alpha: 1)
            : UIColor(red: 0x1B / 255, green: 0x20 / 255, blue: 0x23 / 255, alpha: 1)
        controller.webView?.isOpaque = false
        controller.webView?.backgroundColor = background
        controller.webView?.scrollView.backgroundColor = background
        controller.statusBarStyle = light ? .darkContent : .lightContent
        controller.setNeedsStatusBarAppearanceUpdate()
    }

    @objc func setTheme(_ call: CAPPluginCall) {
        let light = call.getBool("light") ?? false
        UserDefaults.standard.set(light, forKey: Self.key)
        DispatchQueue.main.async {
            if let controller = self.bridge?.viewController as? CAPBridgeViewController { Self.apply(to: controller, light: light) }
            call.resolve()
        }
    }
}

/// iPhone web views can't vibrate by themselves.
@objc(HapticsPlugin)
class HapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "HapticsPlugin"
    let jsName = "AnvilHaptics"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise)]

    @objc func play(_ call: CAPPluginCall) {
        let kind = call.getString("kind") ?? "tap"
        DispatchQueue.main.async {
            switch kind {
            case "success", "pr": UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "warn": UINotificationFeedbackGenerator().notificationOccurred(.warning)
            case "rest":
                for i in 0..<3 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + Double(i) * 0.25) {
                        UINotificationFeedbackGenerator().notificationOccurred(.success)
                    }
                }
            default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
            call.resolve()
        }
    }
}
