package com.anvil.app

import android.content.ContentValues
import android.content.Intent
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File

/** Shares or saves a PNG (the workout share card) from the WebView, which cannot do either itself. */
@CapacitorPlugin(name = "ImageShare")
class ImageSharePlugin : Plugin() {

    private fun safeName(raw: String?): String {
        val cleaned = (raw ?: "anvil.png").replace(Regex("[^A-Za-z0-9._-]"), "-")
        return if (cleaned.endsWith(".png")) cleaned else "$cleaned.png"
    }

    @PluginMethod
    fun share(call: PluginCall) {
        val b64 = call.getString("base64")
        if (b64.isNullOrEmpty()) {
            call.reject("No image data")
            return
        }
        try {
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            val dir = File(context.cacheDir, "shared").apply { mkdirs() }
            val file = File(dir, safeName(call.getString("filename")))
            file.writeBytes(bytes)
            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                call.getString("text")?.let { putExtra(Intent.EXTRA_TEXT, it) }
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, "Share workout").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(chooser)
            val ret = JSObject()
            ret.put("ok", true)
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("Could not share the image: ${e.message}")
        }
    }

    @PluginMethod
    fun save(call: PluginCall) {
        val b64 = call.getString("base64")
        if (b64.isNullOrEmpty()) {
            call.reject("No image data")
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Saving to the gallery needs Android 10 or newer. Use Share instead.")
            return
        }
        try {
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, safeName(call.getString("filename")))
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Anvil")
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("Gallery is not available")
            resolver.openOutputStream(uri)?.use { it.write(bytes) }
                ?: throw IllegalStateException("Could not open the file for writing")
            val done = ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }
            resolver.update(uri, done, null, null)
            val ret = JSObject()
            ret.put("ok", true)
            ret.put("location", "Pictures/Anvil")
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("Could not save the image: ${e.message}")
        }
    }
}
