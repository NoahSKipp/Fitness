package com.anvil.app

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets

/**
 * Pure framing, validation, and chunk-sizing helpers for the ADB sync: SEND protocol.
 * Kept free of Android framework dependencies so it runs directly in JVM unit tests.
 */
object WearAdbSyncProtocol {
    const val DEFAULT_FILE_MODE = 33188 // 0100644 (regular file, rw-r--r--)

    fun buildSendRequest(remotePath: String, mode: Int = DEFAULT_FILE_MODE): ByteArray {
        require(remotePath.isNotBlank()) { "Remote path must not be blank" }
        val spec = "$remotePath,$mode".toByteArray(StandardCharsets.UTF_8)
        val buf = ByteBuffer.allocate(8 + spec.size).order(ByteOrder.LITTLE_ENDIAN)
        buf.put("SEND".toByteArray(StandardCharsets.US_ASCII))
        buf.putInt(spec.size)
        buf.put(spec)
        return buf.array()
    }

    fun buildDataChunkHeader(chunkLength: Int): ByteArray {
        require(chunkLength in 1..65536) { "Invalid DATA chunk length: $chunkLength" }
        val buf = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN)
        buf.put("DATA".toByteArray(StandardCharsets.US_ASCII))
        buf.putInt(chunkLength)
        return buf.array()
    }

    fun buildDonePacket(mtimeSeconds: Int): ByteArray {
        val buf = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN)
        buf.put("DONE".toByteArray(StandardCharsets.US_ASCII))
        buf.putInt(mtimeSeconds)
        return buf.array()
    }

    fun parseSyncResponseHeader(header8: ByteArray): Pair<String, Int> {
        require(header8.size == 8) { "Sync response header must be exactly 8 bytes" }
        val id = String(header8, 0, 4, StandardCharsets.US_ASCII)
        val length = ByteBuffer.wrap(header8, 4, 4).order(ByteOrder.LITTLE_ENDIAN).int
        return id to length
    }

    /**
     * Guarantees (8 + chunkSize) <= maxData so every AdbStream.write() fits inside
     * a single ADB WRTE packet, avoiding libadb-android's multi-WRTE pacing bug.
     */
    fun computeSafeSyncChunkSize(maxData: Int): Int {
        return minOf(64 * 1024 - 8, maxOf(1024, maxData - 8))
    }

    fun parseHostPort(rawHost: String, rawPort: Int): Pair<String, Int> {
        val trimmed = rawHost.trim()
        require(trimmed.isNotEmpty()) { "Watch IP address is required." }

        var host = trimmed
        var port = rawPort

        // Handle accidental "ip:port" pasted into the host input (IPv4 or bracketed IPv6)
        if (trimmed.startsWith("[") && trimmed.contains("]:")) {
            val idx = trimmed.lastIndexOf("]:")
            host = trimmed.substring(1, idx).trim()
            val portStr = trimmed.substring(idx + 2).trim()
            if (portStr.isNotEmpty()) {
                port = portStr.toIntOrNull() ?: throw IllegalArgumentException("Invalid port: $portStr")
            }
        } else if (trimmed.count { it == ':' } == 1) {
            val idx = trimmed.indexOf(':')
            host = trimmed.substring(0, idx).trim()
            val portStr = trimmed.substring(idx + 1).trim()
            if (portStr.isNotEmpty()) {
                port = portStr.toIntOrNull() ?: throw IllegalArgumentException("Invalid port: $portStr")
            }
        }

        require(host.isNotEmpty()) { "Watch IP address is required." }
        require(port in 1..65535) { "Port must be between 1 and 65535." }
        return host to port
    }

    fun normalizePairingCode(raw: String): String {
        val digits = raw.filterNot { it.isWhitespace() || it == '-' }
        require(digits.length == 6 && digits.all { it.isDigit() }) {
            "Pairing code must be exactly 6 digits."
        }
        return digits
    }
}
