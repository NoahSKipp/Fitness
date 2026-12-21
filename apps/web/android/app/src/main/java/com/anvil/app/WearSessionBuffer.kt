package com.anvil.app

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import org.json.JSONObject

object WearSessionBuffer {
    private const val MAX_SAMPLES = 1200

    data class HrSample(
        val timestamp: String,
        val bpm: Int
    )

    data class RawHrSnapshot(
        val samples: List<HrSample>,
        val activeCaloriesKcal: Double,
        val deviceName: String?
    )

    private val lock = Any()
    private val samples = mutableListOf<HrSample>()
    private var deviceName: String? = null
    private var activeCaloriesKcal: Double = 0.0
    private var latestBpm: Int? = null

    @Volatile
    var activePlugin: WearSyncPlugin? = null

    fun recordHeartRate(
        bpm: Int,
        timestamp: String,
        activeCalories: Double?,
        device: String?
    ) {
        if (bpm < 30 || bpm > 240) return
        val eventPayload = JSObject()
        synchronized(lock) {
            latestBpm = bpm
            if (!device.isNullOrBlank()) {
                deviceName = device
            }
            if (activeCalories != null && activeCalories > activeCaloriesKcal) {
                activeCaloriesKcal = activeCalories
            }
            if (samples.size >= MAX_SAMPLES) {
                samples.removeAt(0)
            }
            samples.add(HrSample(timestamp = timestamp, bpm = bpm))

            eventPayload.put("bpm", bpm)
            eventPayload.put("timestamp", timestamp)
            eventPayload.put("activeCaloriesKcal", activeCaloriesKcal)
            if (deviceName != null) {
                eventPayload.put("deviceName", deviceName)
            }
        }
        activePlugin?.emitHeartRate(eventPayload)
    }

    fun emitSetCompleted(json: JSONObject) {
        val obj = JSObject()
        obj.put("workoutId", json.optString("workoutId", ""))
        obj.put("exerciseIndex", json.optInt("exerciseIndex", 0))
        obj.put("setIndex", json.optInt("setIndex", 0))
        if (!json.isNull("weightKg") && json.has("weightKg")) {
            obj.put("weightKg", json.optDouble("weightKg"))
        }
        if (!json.isNull("reps") && json.has("reps")) {
            obj.put("reps", json.optInt("reps"))
        }
        if (json.has("completed")) {
            obj.put("completed", json.optBoolean("completed", true))
        }
        activePlugin?.emitSetCompleted(obj)
    }

    fun emitRestAction(json: JSONObject) {
        val obj = JSObject()
        obj.put("action", json.optString("action", "skip"))
        activePlugin?.emitRestAction(obj)
    }

    fun emitRequestSync() {
        activePlugin?.emitRequestSync()
    }

    fun emitStartWorkout(json: JSONObject) {
        val obj = JSObject()
        if (!json.isNull("routineId") && json.has("routineId")) {
            obj.put("routineId", json.optString("routineId"))
        }
        if (!json.isNull("title") && json.has("title")) {
            obj.put("title", json.optString("title"))
        }
        activePlugin?.emitStartWorkout(obj)
    }

    fun emitFinishWorkout(json: JSONObject) {
        val obj = JSObject()
        if (!json.isNull("workoutId") && json.has("workoutId")) {
            obj.put("workoutId", json.optString("workoutId"))
        }
        activePlugin?.emitFinishWorkout(obj)
    }

    fun emitDiscardWorkout(json: JSONObject) {
        val obj = JSObject()
        if (!json.isNull("workoutId") && json.has("workoutId")) {
            obj.put("workoutId", json.optString("workoutId"))
        }
        activePlugin?.emitDiscardWorkout(obj)
    }

    fun getHeartRateSnapshotRaw(): RawHrSnapshot {
        synchronized(lock) {
            return RawHrSnapshot(
                samples = samples.toList(),
                activeCaloriesKcal = activeCaloriesKcal,
                deviceName = deviceName
            )
        }
    }

    fun snapshot(): JSObject {
        val result = JSObject()
        val arr = JSArray()
        synchronized(lock) {
            result.put("deviceName", deviceName)
            result.put("activeCaloriesKcal", activeCaloriesKcal)
            result.put("latestBpm", latestBpm)
            for (s in samples) {
                val item = JSObject()
                item.put("timestamp", s.timestamp)
                item.put("bpm", s.bpm)
                arr.put(item)
            }
        }
        result.put("samples", arr)
        return result
    }

    fun clear() {
        synchronized(lock) {
            samples.clear()
            deviceName = null
            activeCaloriesKcal = 0.0
            latestBpm = null
        }
    }
}
