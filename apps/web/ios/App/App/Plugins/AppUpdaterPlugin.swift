import AuthenticationServices
import Capacitor
import UIKit

/// iOS does not let an app replace itself. The new version is handed to the sideload store that
/// installed this one, which signs it for the user and keeps the app's data.
@objc(AppUpdaterPlugin)
class AppUpdaterPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    let identifier = "AppUpdaterPlugin"
    let jsName = "AppUpdater"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getAppInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getPendingAuthCallback", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAuthUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openExternalUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "installedStores", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openInStore", returnType: CAPPluginReturnPromise),
    ]
    /// Each one is also listed under LSApplicationQueriesSchemes in Info.plist.
    private static let stores = [("sidestore", "SideStore"), ("altstore-classic", "AltStore"), ("altstore", "AltStore")]
    private var session: ASWebAuthenticationSession?

    @objc func getAppInfo(_ call: CAPPluginCall) {
        let info = Bundle.main.infoDictionary
        call.resolve([
            "versionName": info?["CFBundleShortVersionString"] as? String ?? "",
            "versionCode": Int(info?["CFBundleVersion"] as? String ?? "") ?? 0,
            "packageName": Bundle.main.bundleIdentifier ?? "",
        ])
    }

    @objc func getPendingAuthCallback(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["url": AppLinks.takeAuthUrl() ?? NSNull()])
        }
    }

    /// Sign-in pages: a browser sheet over the app that closes itself once the server answers.
    @objc func openAuthUrl(_ call: CAPPluginCall) {
        guard let url = Self.webUrl(call) else { return call.reject("A web address is required") }
        DispatchQueue.main.async {
            self.session?.cancel()
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "com.anvil.app") { callback, _ in
                DispatchQueue.main.async {
                    if let callback { _ = AppLinks.open(callback) }
                }
            }
            session.presentationContextProvider = self
            self.session = session
            if session.start() { call.resolve() } else { call.reject("Could not open the sign-in page") }
        }
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    @objc func openExternalUrl(_ call: CAPPluginCall) {
        guard let url = Self.webUrl(call) else { return call.reject("A web address is required") }
        Self.open(url, call)
    }

    @objc func installedStores(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["stores": Self.installed().map { $0.1 }])
        }
    }

    /// Opens the download, or with "source" the update list, in the store that is installed.
    @objc func openInStore(_ call: CAPPluginCall) {
        guard let url = Self.webUrl(call) else { return call.reject("A web address is required") }
        let action = call.getBool("source") == true ? "source" : "install"
        DispatchQueue.main.async {
            var link = URLComponents()
            guard let store = Self.installed().first else { return call.reject("SideStore or AltStore is not installed") }
            link.scheme = store.0
            link.host = action
            link.queryItems = [URLQueryItem(name: "url", value: url.absoluteString)]
            guard let target = link.url else { return call.reject("Could not open the store") }
            Self.open(target, call)
        }
    }

    @MainActor private static func installed() -> [(String, String)] {
        var names = Set<String>()
        return stores.filter { UIApplication.shared.canOpenURL(URL(string: "\($0.0)://")!) && names.insert($0.1).inserted }
    }

    private static func webUrl(_ call: CAPPluginCall) -> URL? {
        guard let url = URL(string: call.getString("url") ?? ""), ["http", "https"].contains(url.scheme?.lowercased()) else { return nil }
        return url
    }

    private static func open(_ url: URL, _ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.open(url) { ok in
                if ok { call.resolve() } else { call.reject("Could not open the link") }
            }
        }
    }
}
