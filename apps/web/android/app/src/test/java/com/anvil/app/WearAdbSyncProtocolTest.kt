package com.anvil.app

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class WearAdbSyncProtocolTest {

    @Test
    fun buildSendRequest_encodesMagicLengthAndMode() {
        val path = "/data/local/tmp/anvil-wear.apk"
        val packet = WearAdbSyncProtocol.buildSendRequest(path)
        val expectedSpec = "$path,${WearAdbSyncProtocol.DEFAULT_FILE_MODE}".toByteArray(StandardCharsets.UTF_8)

        assertEquals("SEND", String(packet, 0, 4, StandardCharsets.US_ASCII))
        val len = ByteBuffer.wrap(packet, 4, 4).order(ByteOrder.LITTLE_ENDIAN).int
        assertEquals(expectedSpec.size, len)
        assertEquals(
            String(expectedSpec, StandardCharsets.UTF_8),
            String(packet, 8, len, StandardCharsets.UTF_8)
        )
        assertEquals(8 + expectedSpec.size, packet.size)
    }

    @Test
    fun buildDataChunkHeader_encodesDataMagicAndLength() {
        val header = WearAdbSyncProtocol.buildDataChunkHeader(4088)
        assertEquals(8, header.size)
        assertEquals("DATA", String(header, 0, 4, StandardCharsets.US_ASCII))
        val len = ByteBuffer.wrap(header, 4, 4).order(ByteOrder.LITTLE_ENDIAN).int
        assertEquals(4088, len)
    }

    @Test
    fun buildDonePacket_encodesDoneMagicAndTimestamp() {
        val ts = 1_766_328_000
        val packet = WearAdbSyncProtocol.buildDonePacket(ts)
        assertEquals(8, packet.size)
        assertEquals("DONE", String(packet, 0, 4, StandardCharsets.US_ASCII))
        val actualTs = ByteBuffer.wrap(packet, 4, 4).order(ByteOrder.LITTLE_ENDIAN).int
        assertEquals(ts, actualTs)
    }

    @Test
    fun parseSyncResponseHeader_handlesOkayAndFail() {
        val okay = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN)
            .put("OKAY".toByteArray(StandardCharsets.US_ASCII))
            .putInt(0)
            .array()
        assertEquals("OKAY" to 0, WearAdbSyncProtocol.parseSyncResponseHeader(okay))

        val fail = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN)
            .put("FAIL".toByteArray(StandardCharsets.US_ASCII))
            .putInt(19)
            .array()
        assertEquals("FAIL" to 19, WearAdbSyncProtocol.parseSyncResponseHeader(fail))
    }

    @Test
    fun computeSafeSyncChunkSize_respectsMaxDataAndCapsAt64K() {
        assertEquals(4088, WearAdbSyncProtocol.computeSafeSyncChunkSize(4096))
        assertTrue(8 + WearAdbSyncProtocol.computeSafeSyncChunkSize(4096) <= 4096)

        assertEquals(65528, WearAdbSyncProtocol.computeSafeSyncChunkSize(262144))
        assertTrue(8 + WearAdbSyncProtocol.computeSafeSyncChunkSize(262144) <= 262144)

        assertEquals(65528, WearAdbSyncProtocol.computeSafeSyncChunkSize(1048576))
        assertTrue(8 + WearAdbSyncProtocol.computeSafeSyncChunkSize(1048576) <= 1048576)
    }

    @Test
    fun parseHostPort_supportsSeparateAndCombinedValues() {
        assertEquals("192.168.1.42" to 37891, WearAdbSyncProtocol.parseHostPort(" 192.168.1.42 ", 37891))
        assertEquals("192.168.1.42" to 37891, WearAdbSyncProtocol.parseHostPort("192.168.1.42:37891", 0))
        assertEquals("192.168.1.42" to 41234, WearAdbSyncProtocol.parseHostPort("192.168.1.42:41234", 37891))
    }

    @Test(expected = IllegalArgumentException::class)
    fun parseHostPort_rejectsInvalidPort() {
        WearAdbSyncProtocol.parseHostPort("192.168.1.42", 70000)
    }

    @Test
    fun normalizePairingCode_stripsFormattingAndValidatesDigits() {
        assertEquals("482913", WearAdbSyncProtocol.normalizePairingCode(" 482-913 "))
        assertEquals("001234", WearAdbSyncProtocol.normalizePairingCode("001 234"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun normalizePairingCode_rejectsShortCode() {
        WearAdbSyncProtocol.normalizePairingCode("12345")
    }
}
