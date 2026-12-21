package com.anvil.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import io.github.muntashirakon.adb.AdbConnection
import io.github.muntashirakon.adb.AdbPairingRequiredException
import io.github.muntashirakon.adb.AdbStream
import io.github.muntashirakon.adb.PairingConnectionCtx
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLProtocolException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

@CapacitorPlugin(name = "WearInstaller")
class WearInstallerPlugin : Plugin() {
    companion object {
        private const val MAX_REDIRECTS = 5
        private const val REMOTE_APK_PATH = "/data/local/tmp/anvil-wear.apk"
        private const val WEAR_ACTIVITY_COMPONENT = "com.anvil.app/com.anvil.wear.WearMainActivity"
        private val ALLOWED_HOSTS = setOf(
            "github.com",
            "api.github.com",
            "objects.githubusercontent.com",
            "release-assets.githubusercontent.com",
            "github-releases.githubusercontent.com"
        )
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var mdnsScanner: WearAdbMdnsScanner? = null

    override fun load() {
        super.load()
        mdnsScanner = WearAdbMdnsScanner(context) { endpoints ->
            val obj = JSObject().put("endpoints", endpointsToJsArray(endpoints))
            notifyListeners("wearEndpointDiscovered", obj)
        }
    }

    override fun handleOnDestroy() {
        mdnsScanner?.stop()
        mdnsScanner = null
        scope.cancel()
        super.handleOnDestroy()
    }

    private fun isTrustedHost(host: String?): Boolean {
        if (host.isNullOrBlank()) return false
        val lower = host.lowercase()
        return ALLOWED_HOSTS.contains(lower) || lower.endsWith(".githubusercontent.com")
    }

    private fun isWifiConnected(): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            val network = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
        } catch (_: Exception) {
            false
        }
    }

    private fun endpointsToJsArray(list: List<WearAdbEndpoint>): JSArray {
        val arr = JSArray()
        for (ep in list) {
            arr.put(
                JSObject()
                    .put("id", ep.id)
                    .put("serviceName", ep.serviceName)
                    .put("host", ep.host)
                    .put("port", ep.port)
                    .put("kind", ep.kind)
            )
        }
        return arr
    }

    private fun emitProgress(
        phase: String,
        progress: Int,
        bytesTransferred: Long? = null,
        totalBytes: Long? = null,
        message: String? = null
    ) {
        val obj = JSObject()
            .put("phase", phase)
            .put("progress", progress.coerceIn(0, 100))
        if (bytesTransferred != null) obj.put("bytesTransferred", bytesTransferred)
        if (totalBytes != null) obj.put("totalBytes", totalBytes)
        if (message != null) obj.put("message", message)
        notifyListeners("wearInstallProgress", obj)
    }

    @PluginMethod
    fun getState(call: PluginCall) {
        val lastPort = WearAdbKeyStore.getLastConnectPort(context)
        val ret = JSObject()
            .put("supported", true)
            .put("hasPairedKey", WearAdbKeyStore.hasPaired(context))
            .put("lastHost", WearAdbKeyStore.getLastHost(context))
            .put("lastConnectPort", if (lastPort > 0) lastPort else null)
            .put("wifiConnected", isWifiConnected())
            .put("discoveredEndpoints", endpointsToJsArray(mdnsScanner?.currentEndpoints().orEmpty()))
        call.resolve(ret)
    }

    @PluginMethod
    fun startDiscovery(call: PluginCall) {
        mdnsScanner?.start()
        val ret = JSObject()
            .put("ok", true)
            .put("endpoints", endpointsToJsArray(mdnsScanner?.currentEndpoints().orEmpty()))
        call.resolve(ret)
    }

    @PluginMethod
    fun stopDiscovery(call: PluginCall) {
        mdnsScanner?.stop()
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun resetPairing(call: PluginCall) {
        WearAdbKeyStore.resetPairing(context)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun pairWatch(call: PluginCall) {
        val rawHost = call.getString("host") ?: ""
        val rawPort = call.getInt("port") ?: 0
        val rawCode = call.getString("code") ?: ""

        val (host, port) = try {
            WearAdbSyncProtocol.parseHostPort(rawHost, rawPort)
        } catch (e: Exception) {
            call.reject(e.message ?: "Invalid pairing IP or port.")
            return
        }

        val code = try {
            WearAdbSyncProtocol.normalizePairingCode(rawCode)
        } catch (e: Exception) {
            call.reject(e.message ?: "Invalid 6-digit pairing code.")
            return
        }

        scope.launch {
            var activePairing: PairingConnectionCtx? = null
            try {
                val creds = WearAdbKeyStore.loadKeyPair(context)
                withTimeout(15_000L) {
                    val ctx = PairingConnectionCtx(
                        host,
                        port,
                        code.toByteArray(StandardCharsets.UTF_8),
                        creds.privateKey,
                        creds.certificate,
                        "Anvil"
                    )
                    activePairing = ctx
                    ctx.use { it.start() }
                }
                WearAdbKeyStore.setHasPaired(context, true)
                WearAdbKeyStore.setLastHost(context, host)
                call.resolve(JSObject().put("paired", true).put("host", host))
            } catch (e: Exception) {
                try {
                    activePairing?.close()
                } catch (_: Exception) {
                    // ignore
                }
                call.reject(translatePairingError(e, host, port))
            }
        }
    }

    private fun translatePairingError(e: Exception, host: String, port: Int): String {
        val msg = e.message ?: e.cause?.message ?: e.javaClass.simpleName
        return when {
            e is kotlinx.coroutines.TimeoutCancellationException || e is SocketTimeoutException ->
                "Timed out reaching $host:$port. Make sure the 'Pair new device' screen stays open on your watch and both devices share the same Wi-Fi."
            e is ConnectException || msg.contains("ECONNREFUSED", ignoreCase = true) ->
                "Connection refused at $host:$port. Double-check the Pairing Port shown under 'Pair new device' on your watch."
            msg.contains("Exchanging message", ignoreCase = true) ||
                msg.contains("peer info", ignoreCase = true) ||
                msg.contains("spake", ignoreCase = true) ->
                "Pairing code rejected. Confirm the 6-digit code matches the screen on your watch and try again."
            else -> "Pairing failed: $msg"
        }
    }

    @PluginMethod
    fun installWearApk(call: PluginCall) {
        val rawHost = call.getString("host") ?: ""
        val rawPort = call.getInt("port") ?: 0
        val apkUrl = call.getString("apkUrl")?.trim() ?: ""
        val fileName = call.getString("fileName")?.trim().takeUnless { it.isNullOrEmpty() }
            ?: "anvil-wear-release.apk"

        val (host, port) = try {
            WearAdbSyncProtocol.parseHostPort(rawHost, rawPort)
        } catch (e: Exception) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("needsPairing", false)
                    .put("error", e.message ?: "Invalid watch IP or connect port.")
            )
            return
        }

        if (apkUrl.isEmpty()) {
            call.resolve(
                JSObject()
                    .put("ok", false)
                    .put("needsPairing", false)
                    .put("error", "Missing Wear OS APK download URL.")
            )
            return
        }

        val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").let {
            if (it.lowercase().endsWith(".apk")) it else "$it.apk"
        }

        scope.launch {
            var conn: AdbConnection? = null
            try {
                // Phase 1: Download or reuse cached APK
                val apkFile = downloadWearApk(apkUrl, safeName)

                // Phase 2: Connect over Wireless ADB
                emitProgress("connecting", 0, message = "Connecting to watch at $host:$port...")
                val creds = WearAdbKeyStore.loadKeyPair(context)
                val builtConn = AdbConnection.Builder(host, port)
                    .setApi(Build.VERSION_CODES.R)
                    .setPrivateKey(creds.privateKey)
                    .setCertificate(creds.certificate)
                    .setDeviceName("Anvil")
                    .build()
                conn = builtConn

                // Always use explicit timeout overload; Builder.connect() has an inverted condition in libadb-android 3.1.1
                val connected = builtConn.connect(25, TimeUnit.SECONDS, false)
                if (!connected) {
                    call.resolve(
                        JSObject()
                            .put("ok", false)
                            .put("needsPairing", true)
                            .put("error", "Watch didn't accept the connection. Complete Step 2 (Pair Watch) first, or tap Allow on your watch.")
                    )
                    return@launch
                }

                // Phase 3: Push APK via sync: SEND protocol
                pushApkViaSync(builtConn, apkFile)

                // Phase 4: Install via pm install -r
                emitProgress("installing", 100, message = "Installing on watch (takes 10–25s)...")
                val installOutput = runShellCommand(builtConn, "pm install -r $REMOTE_APK_PATH").trim()

                if (!installOutput.contains("Success", ignoreCase = true)) {
                    val friendlyError = when {
                        installOutput.contains("INSTALL_FAILED_UPDATE_INCOMPATIBLE", ignoreCase = true) ->
                            "An older Anvil build with a different signature is on your watch. Uninstall Anvil from the watch first, then retry."
                        installOutput.contains("INSTALL_FAILED_INSUFFICIENT_STORAGE", ignoreCase = true) ->
                            "Your watch doesn't have enough free storage to install Anvil."
                        installOutput.contains("INSTALL_FAILED_VERSION_DOWNGRADE", ignoreCase = true) ->
                            "A newer version of Anvil is already installed on your watch."
                        else -> "Watch install failed: ${installOutput.ifEmpty { "Unknown pm error" }}"
                    }
                    call.resolve(
                        JSObject()
                            .put("ok", false)
                            .put("needsPairing", false)
                            .put("output", installOutput)
                            .put("error", friendlyError)
                    )
                    return@launch
                }

                // Phase 5: Best-effort launch on watch
                var launched = false
                try {
                    val launchOut = runShellCommand(builtConn, "am start -n $WEAR_ACTIVITY_COMPONENT")
                    launched = !launchOut.contains("Error", ignoreCase = true)
                } catch (_: Exception) {
                    launched = false
                }

                WearAdbKeyStore.setHasPaired(context, true)
                WearAdbKeyStore.setLastHost(context, host)
                WearAdbKeyStore.setLastConnectPort(context, port)
                emitProgress("done", 100, message = "Installed & launched on watch!")

                call.resolve(
                    JSObject()
                        .put("ok", true)
                        .put("output", installOutput)
                        .put("launched", launched)
                )
            } catch (e: AdbPairingRequiredException) {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("needsPairing", true)
                        .put("error", "Watch isn't paired yet — complete Step 2 (Pair Watch) first.")
                )
            } catch (e: SSLProtocolException) {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("needsPairing", true)
                        .put("error", "Watch rejected the TLS handshake — complete Step 2 (Pair Watch) first.")
                )
            } catch (e: SSLHandshakeException) {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("needsPairing", true)
                        .put("error", "Watch rejected the TLS handshake — complete Step 2 (Pair Watch) first.")
                )
            } catch (e: Exception) {
                val msg = e.message ?: e.cause?.message ?: e.javaClass.simpleName
                val isReachError = e is ConnectException || e is SocketTimeoutException ||
                    msg.contains("ECONNREFUSED", ignoreCase = true) ||
                    msg.contains("timed out", ignoreCase = true)
                val friendly = if (isReachError) {
                    "Could not reach watch at $host:$port. Confirm Wireless debugging is ON and the Connect Port matches the watch screen."
                } else {
                    "Install failed: $msg"
                }
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("needsPairing", false)
                        .put("error", friendly)
                )
            } finally {
                if (conn != null) {
                    try {
                        runShellCommand(conn, "rm -f $REMOTE_APK_PATH")
                    } catch (_: Exception) {
                        // ignore cleanup errors
                    }
                    try {
                        conn.close()
                    } catch (_: Exception) {
                        // ignore
                    }
                }
            }
        }
    }

    private fun downloadWearApk(rawUrl: String, safeName: String): File {
        val dir = File(context.cacheDir, "wear-updates")
        if (!dir.exists()) {
            dir.mkdirs()
        }
        val targetFile = File(dir, safeName)
        val tmpFile = File(dir, "$safeName.tmp")

        var conn: HttpURLConnection? = null
        try {
            var currentUrl = URL(rawUrl)
            var connectedOk = false
            for (hop in 0..MAX_REDIRECTS) {
                if (!currentUrl.protocol.equals("https", ignoreCase = true) || !isTrustedHost(currentUrl.host)) {
                    throw IOException("Untrusted APK host: ${currentUrl.host}")
                }
                conn = (currentUrl.openConnection() as HttpURLConnection).apply {
                    instanceFollowRedirects = false
                    connectTimeout = 15_000
                    readTimeout = 30_000
                    setRequestProperty("User-Agent", "Anvil-Wear-Installer")
                }
                conn.connect()

                val code = conn.responseCode
                if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                    code == HttpURLConnection.HTTP_MOVED_TEMP ||
                    code == HttpURLConnection.HTTP_SEE_OTHER ||
                    code == 307 || code == 308
                ) {
                    val location = conn.getHeaderField("Location")
                    conn.disconnect()
                    conn = null
                    if (location.isNullOrEmpty()) {
                        throw IOException("Redirect missing Location header")
                    }
                    currentUrl = URL(currentUrl, location)
                    continue
                }
                if (code !in 200..299) {
                    throw IOException("Download failed with HTTP $code")
                }
                connectedOk = true
                break
            }

            if (!connectedOk || conn == null) {
                throw IOException("Too many redirects while downloading Wear OS APK")
            }

            val totalBytes = conn.contentLengthLong
            if (targetFile.exists() && targetFile.length() > 1_000_000L && totalBytes > 0L && targetFile.length() == totalBytes) {
                emitProgress(
                    "downloading",
                    100,
                    bytesTransferred = targetFile.length(),
                    totalBytes = totalBytes,
                    message = "Using cached Wear OS APK"
                )
                return targetFile
            }

            // Clean old APKs in cache directory
            dir.listFiles()?.forEach { file ->
                if (file.name != tmpFile.name && file.name != targetFile.name) {
                    file.delete()
                }
            }

            emitProgress("downloading", 0, 0L, if (totalBytes > 0) totalBytes else null, "Downloading Wear OS APK...")
            val buffer = ByteArray(16 * 1024)
            var downloaded = 0L
            var lastPct = -1

            conn.inputStream.use { input ->
                FileOutputStream(tmpFile).use { output ->
                    while (true) {
                        val n = input.read(buffer)
                        if (n == -1) break
                        output.write(buffer, 0, n)
                        downloaded += n
                        if (totalBytes > 0) {
                            val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            if (pct != lastPct) {
                                lastPct = pct
                                emitProgress("downloading", pct, downloaded, totalBytes, "Downloading Wear OS APK...")
                            }
                        }
                    }
                    output.flush()
                }
            }

            if (targetFile.exists()) targetFile.delete()
            if (!tmpFile.renameTo(targetFile)) {
                tmpFile.copyTo(targetFile, overwrite = true)
                tmpFile.delete()
            }

            emitProgress(
                "downloading",
                100,
                downloaded,
                if (totalBytes > 0) totalBytes else downloaded,
                "Download complete"
            )
            return targetFile
        } finally {
            conn?.disconnect()
            if (tmpFile.exists()) tmpFile.delete()
        }
    }

    private fun pushApkViaSync(conn: AdbConnection, apkFile: File) {
        val totalBytes = apkFile.length()
        val chunkSize = WearAdbSyncProtocol.computeSafeSyncChunkSize(conn.maxData)
        emitProgress("pushing", 0, 0L, totalBytes, "Pushing APK to watch...")

        var syncStream: AdbStream? = null
        try {
            syncStream = conn.open("sync:")
            val sendReq = WearAdbSyncProtocol.buildSendRequest(REMOTE_APK_PATH)
            syncStream.write(sendReq, 0, sendReq.size)
            syncStream.flush()

            val frame = ByteArray(8 + chunkSize)
            var sent = 0L
            var lastPct = -1

            FileInputStream(apkFile).use { fis ->
                while (true) {
                    val read = fis.read(frame, 8, chunkSize)
                    if (read <= 0) break
                    val header = WearAdbSyncProtocol.buildDataChunkHeader(read)
                    System.arraycopy(header, 0, frame, 0, 8)
                    // Single write call guarantees (8 + read) <= conn.maxData (one ADB WRTE packet)
                    syncStream.write(frame, 0, 8 + read)
                    sent += read
                    if (totalBytes > 0) {
                        val pct = ((sent * 100L) / totalBytes).toInt().coerceIn(0, 100)
                        if (pct != lastPct) {
                            lastPct = pct
                            emitProgress("pushing", pct, sent, totalBytes, "Pushing APK to watch...")
                        }
                    }
                }
            }

            val mtimeSeconds = (apkFile.lastModified() / 1000L).toInt()
            val donePacket = WearAdbSyncProtocol.buildDonePacket(mtimeSeconds)
            syncStream.write(donePacket, 0, donePacket.size)
            syncStream.flush()

            val input = syncStream.openInputStream()
            val replyHeader = readFully(input, 8)
            val (statusId, statusLen) = WearAdbSyncProtocol.parseSyncResponseHeader(replyHeader)
            if (statusId != "OKAY") {
                val errMsg = if (statusLen in 1..4096) {
                    String(readFully(input, statusLen), StandardCharsets.UTF_8)
                } else {
                    "Unexpected sync status: $statusId"
                }
                throw IOException("Failed to push APK to watch: $errMsg")
            }

            emitProgress("pushing", 100, totalBytes, totalBytes, "APK pushed to watch")
        } finally {
            try {
                syncStream?.close()
            } catch (_: Exception) {
                // ignore
            }
        }
    }

    private fun readFully(input: InputStream, count: Int): ByteArray {
        val out = ByteArray(count)
        var offset = 0
        while (offset < count) {
            val n = input.read(out, offset, count - offset)
            if (n < 0) throw EOFException("Unexpected end of ADB stream after $offset/$count bytes")
            offset += n
        }
        return out
    }

    private fun runShellCommand(conn: AdbConnection, command: String): String {
        val stream = conn.open("shell:$command")
        val baos = ByteArrayOutputStream()
        val buf = ByteArray(4096)
        try {
            val input = stream.openInputStream()
            while (true) {
                val n = try {
                    input.read(buf)
                } catch (e: IOException) {
                    // libadb-android throws IOException("Stream closed.") on normal peer EOF
                    if (stream.isClosed || (e.message?.contains("Stream closed", ignoreCase = true) == true)) {
                        break
                    }
                    throw e
                }
                if (n < 0) break
                baos.write(buf, 0, n)
            }
        } finally {
            try {
                stream.close()
            } catch (_: Exception) {
                // ignore
            }
        }
        return baos.toString(StandardCharsets.UTF_8.name())
    }
}
