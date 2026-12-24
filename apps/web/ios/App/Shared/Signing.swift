import Foundation

/// What this copy of the app was signed for. Sideload tools (AltStore, SideStore, Xcode) sign it
/// again with the user's own Apple account: they rename the app group and may leave features out.
enum Signing {
    /// The entitlements of the embedded profile. Nil in the simulator and in App Store builds.
    static let entitlements: [String: Any]? = {
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let data = try? Data(contentsOf: url),
              let start = data.range(of: Data("<?xml".utf8)),
              let end = data.range(of: Data("</plist>".utf8), in: start.lowerBound..<data.endIndex),
              let plist = try? PropertyListSerialization.propertyList(from: data[start.lowerBound..<end.upperBound], format: nil)
        else { return nil }
        return (plist as? [String: Any])?["Entitlements"] as? [String: Any]
    }()

    /// The group that the app and its widgets share. Nil when this copy was signed without one.
    static let appGroup: String? = {
        let signed = entitlements?["com.apple.security.application-groups"] as? [String] ?? []
        let renamed = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []
        return (signed + renamed + ["group.com.anvil.app"]).first {
            FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) != nil
        }
    }()

    static var allowsHealth: Bool {
        guard let entitlements else { return true }
        return entitlements["com.apple.developer.healthkit"] as? Bool ?? false
    }
}
