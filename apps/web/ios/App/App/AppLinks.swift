import Capacitor
import Foundation

/// Hands over what opened the app: a finished sign-in, a widget or a notification. The page may not
/// be loaded yet, so each is also kept until it asks (the same way as MainActivity on Android).
@MainActor
enum AppLinks {
    static weak var bridge: CAPBridgeProtocol?
    private static var authUrl: String?
    private static var action: String?

    static func open(_ url: URL) -> Bool {
        guard ["com.anvil.app", "anvil"].contains(url.scheme?.lowercased()) else { return false }
        switch url.host {
        case "auth":
            authUrl = url.absoluteString
        case "widget":
            action = url.lastPathComponent
        default:
            return false
        }
        deliver()
        return true
    }

    static func open(action name: String) {
        action = name
        deliver()
    }

    static func takeAuthUrl() -> String? {
        defer { authUrl = nil }
        return authUrl
    }

    static func takeAction() -> String? {
        defer { action = nil }
        return action
    }

    static func deliver() {
        if let authUrl {
            send(event: "anvilAuthCallback", key: "url", value: authUrl, buffer: "__pendingAnvilAuthUrl")
        }
        if let action {
            send(event: "anvilWidgetAction", key: "action", value: action, buffer: "__pendingAnvilWidgetAction")
        }
    }

    static func resumed() {
        deliver()
        bridge?.eval(js: "window.dispatchEvent(new Event('anvilAppResume'));")
    }

    private static func send(event: String, key: String, value: String, buffer: String) {
        guard let data = try? JSONEncoder().encode(value), let quoted = String(data: data, encoding: .utf8) else { return }
        bridge?.eval(js: "(function(){var v=\(quoted);window.\(buffer)=v;window.dispatchEvent(new CustomEvent('\(event)',{detail:{\(key):v}}));})();")
    }
}
