import Capacitor
import Photos
import UIKit

/// Shares or saves a file made in the page, such as the workout share card.
@objc(ImageSharePlugin)
class ImageSharePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "ImageSharePlugin"
    let jsName = "ImageShare"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "targets", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
    ]

    /// iOS does not tell which apps are installed; its share sheet lists them itself.
    @objc func targets(_ call: CAPPluginCall) {
        call.resolve(["apps": []])
    }

    /// The caption is left out: several apps refuse a picture that comes together with text.
    @objc func share(_ call: CAPPluginCall) {
        guard let data = Data(base64Encoded: call.getString("base64") ?? "") else { return call.reject("The file is missing") }
        let name = (call.getString("filename") ?? "anvil.png").replacingOccurrences(of: "/", with: "-")
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do { try data.write(to: file) } catch { return call.reject("Could not prepare the file: \(error.localizedDescription)") }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController else { return call.reject("Could not open the share sheet") }
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = host.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.maxY - 40, width: 1, height: 1)
            sheet.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: file) }
            host.present(sheet, animated: true) { call.resolve(["ok": true]) }
        }
    }

    @objc func save(_ call: CAPPluginCall) {
        guard let data = Data(base64Encoded: call.getString("base64") ?? "") else { return call.reject("The picture is missing") }
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                return call.reject("Allow Anvil to add photos in the iPhone settings")
            }
            PHPhotoLibrary.shared().performChanges {
                PHAssetCreationRequest.forAsset().addResource(with: .photo, data: data, options: nil)
            } completionHandler: { ok, error in
                if ok { call.resolve(["ok": true, "location": "Photos"]) } else { call.reject(error?.localizedDescription ?? "Could not save the picture") }
            }
        }
    }
}
