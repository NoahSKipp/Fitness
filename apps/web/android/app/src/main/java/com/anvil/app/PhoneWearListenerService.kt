package com.anvil.app

import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import java.nio.charset.StandardCharsets
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject

class PhoneWearListenerService : WearableListenerService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    override fun onMessageReceived(messageEvent: MessageEvent) {
        val raw = try {
            String(messageEvent.data, StandardCharsets.UTF_8)
        } catch (_: Exception) {
            return
        }

        val json = try {
            if (raw.isBlank()) JSONObject() else JSONObject(raw)
        } catch (_: Exception) {
            JSONObject()
        }

        when (messageEvent.path) {
            "/anvil/watch/set_complete" -> {
                if (json.optBoolean("completed", true)) {
                    WorkoutNotifier.onWatchSetCompleted(applicationContext, json.optInt("exerciseIndex", 0), json.optInt("setIndex", 0))
                }
                if (WearSessionBuffer.activePlugin != null) {
                    WearSessionBuffer.emitSetCompleted(json)
                } else {
                    val exIdx = json.optInt("exerciseIndex", 0)
                    val setIdx = json.optInt("setIndex", 0)
                    val weightKg = if (json.has("weightKg") && !json.isNull("weightKg")) json.optDouble("weightKg") else null
                    val reps = if (json.has("reps") && !json.isNull("reps")) json.optInt("reps") else null
                    val completed = json.optBoolean("completed", true)
                    scope.launch {
                        WearBackgroundBridge.completeSetFromApi(
                            applicationContext,
                            exIdx,
                            setIdx,
                            weightKg,
                            reps,
                            completed
                        )
                    }
                }
            }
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
            "/anvil/watch/request_sync" -> {
                if (WearSessionBuffer.activePlugin != null) {
                    WearSessionBuffer.emitRequestSync()
                } else {
                    scope.launch {
                        WearBackgroundBridge.syncRoutinesFromApi(applicationContext)
                    }
                }
            }
            "/anvil/watch/start_workout" -> {
                if (WearSessionBuffer.activePlugin != null) {
                    WearSessionBuffer.emitStartWorkout(json)
                } else {
                    val routineId = if (json.has("routineId") && !json.isNull("routineId")) json.optString("routineId") else null
                    val title = if (json.has("title") && !json.isNull("title")) json.optString("title") else null
                    scope.launch {
                        WearBackgroundBridge.startWorkoutFromApi(applicationContext, routineId, title)
                    }
                }
            }
            "/anvil/watch/finish_workout" -> {
                if (WearSessionBuffer.activePlugin != null) {
                    WearSessionBuffer.emitFinishWorkout(json)
                } else {
                    val workoutId = if (json.has("workoutId") && !json.isNull("workoutId")) json.optString("workoutId") else null
                    scope.launch {
                        WearBackgroundBridge.finishWorkoutFromApi(applicationContext, workoutId)
                    }
                }
            }
            "/anvil/watch/discard_workout" -> {
                if (WearSessionBuffer.activePlugin != null) {
                    WearSessionBuffer.emitDiscardWorkout(json)
                } else {
                    val workoutId = if (json.has("workoutId") && !json.isNull("workoutId")) json.optString("workoutId") else null
                    scope.launch {
                        WearBackgroundBridge.discardWorkoutFromApi(applicationContext, workoutId)
                    }
                }
            }
        }
    }
}
