package com.anvil.app

import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import java.nio.charset.StandardCharsets
import java.time.Instant
import org.json.JSONObject

class PhoneWearListenerService : WearableListenerService() {
    override fun onMessageReceived(messageEvent: MessageEvent) {
        val raw = try {
            String(messageEvent.data, StandardCharsets.UTF_8)
        } catch (_: Exception) {
            return
        }

        val json = try {
            JSONObject(raw)
        } catch (_: Exception) {
            return
        }

        when (messageEvent.path) {
            "/anvil/watch/set_complete" -> WearSessionBuffer.emitSetCompleted(json)
            "/anvil/watch/rest_action" -> WearSessionBuffer.emitRestAction(json)
            "/anvil/watch/hr" -> {
                val bpm = json.optInt("bpm", 0)
                val ts = json.optString("timestamp", Instant.now().toString())
                val activeCalories = if (json.has("activeCaloriesKcal") && !json.isNull("activeCaloriesKcal")) {
                    json.optDouble("activeCaloriesKcal")
                } else {
                    null
                }
                val device = if (json.has("deviceName") && !json.isNull("deviceName")) {
                    json.optString("deviceName")
                } else {
                    null
                }
                WearSessionBuffer.recordHeartRate(
                    bpm = bpm,
                    timestamp = ts,
                    activeCalories = activeCalories,
                    device = device
                )
            }
        }
    }
}
