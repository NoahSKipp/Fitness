package com.anvil.app

import android.content.Context
import android.net.Uri
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.time.DayOfWeek
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject

/**
 * Shared Wearable DataClient/MessageClient push helpers and REST API background fallbacks
 * so watch commands work even when the phone WebView is suspended or locked.
 */
object WearBackgroundBridge {
    const val PATH_ROUTINES_CATALOG = "/anvil/routines/catalog"
    const val PATH_WORKOUT_STATE = "/anvil/workout/state"
    const val PATH_WORKOUT_FINISH = "/anvil/workout/finish"

    suspend fun pushRoutinesCatalog(context: Context, json: String): Int {
        return pushDataAndMessage(context, PATH_ROUTINES_CATALOG, json)
    }

    suspend fun pushWorkoutState(context: Context, json: String): Int {
        // Remember the latest state so the phone notification can follow watch actions while the
        // WebView is asleep.
        context.getSharedPreferences("anvil_wear_last_state", Context.MODE_PRIVATE).edit().putString("json", json).apply()
        val sent = pushDataAndMessage(context, PATH_WORKOUT_STATE, json)
        openWatchAppForNewWorkout(context, json)
        return sent
    }

    /**
     * Asks the watch to open the Anvil app the first time it hears about a workout. This is the
     * supported phone-to-watch launch path (RemoteActivityHelper); no special permission is needed.
     */
    private suspend fun openWatchAppForNewWorkout(context: Context, json: String) {
        try {
            val id = JSONObject(json).optString("workoutId", "")
            if (id.isBlank()) return
            val prefs = context.getSharedPreferences("anvil_wear_remote", Context.MODE_PRIVATE)
            if (prefs.getString("last_opened_workout", null) == id) return
            prefs.edit().putString("last_opened_workout", id).apply()
            val intent = android.content.Intent(android.content.Intent.ACTION_VIEW)
                .addCategory(android.content.Intent.CATEGORY_BROWSABLE)
                .setData(Uri.parse("anvil://wear/workout"))
            val helper = androidx.wear.remote.interactions.RemoteActivityHelper(context)
            val nodes = Wearable.getNodeClient(context).connectedNodes.await()
            for (node in nodes) {
                try {
                    // Returns a ListenableFuture; fire-and-forget is enough here.
                    helper.startRemoteActivity(intent, node.id)
                } catch (_: Exception) {
                    // watch unreachable or app missing: the watch notification fallback still applies
                }
            }
        } catch (_: Exception) {
            // never let a launch failure affect syncing
        }
    }

    suspend fun pushWorkoutFinished(context: Context, workoutId: String) {
        try {
            val payload = JSONObject().put("workoutId", workoutId).toString()
                .toByteArray(StandardCharsets.UTF_8)
            val nodes = Wearable.getNodeClient(context).connectedNodes.await()
            for (node in nodes) {
                try {
                    Wearable.getMessageClient(context)
                        .sendMessage(node.id, PATH_WORKOUT_FINISH, payload)
                        .await()
                } catch (_: Exception) {
                    // ignore per-node errors
                }
            }
            try {
                Wearable.getDataClient(context)
                    .deleteDataItems(Uri.parse("wear://*$PATH_WORKOUT_STATE"))
                    .await()
            } catch (_: Exception) {
                // ignore
            }
        } catch (_: Exception) {
            // ignore when Play Services Wearable unavailable
        }
    }

    private suspend fun pushDataAndMessage(context: Context, path: String, json: String): Int {
        if (json.isBlank()) return 0
        val bytes = json.toByteArray(StandardCharsets.UTF_8)
        try {
            val putReq = PutDataMapRequest.create(path).apply {
                dataMap.putString("payload", json)
                dataMap.putLong("updatedAt", System.currentTimeMillis())
            }.asPutDataRequest().setUrgent()

            try {
                Wearable.getDataClient(context).putDataItem(putReq).await()
            } catch (_: Exception) {
                // non-fatal if DataClient unavailable
            }

            val nodes = Wearable.getNodeClient(context).connectedNodes.await()
            var sent = 0
            for (node in nodes) {
                try {
                    Wearable.getMessageClient(context)
                        .sendMessage(node.id, path, bytes)
                        .await()
                    sent++
                } catch (_: Exception) {
                    // continue to other nodes
                }
            }
            return sent
        } catch (_: Exception) {
            return 0
        }
    }

    suspend fun syncRoutinesFromApi(context: Context): Boolean {
        val snap = WidgetDataStore.load(context)
        if (!snap.hasCredentials) return false
        return try {
            val foldersRes = apiRequest(snap, "GET", "/api/v1/routine-folders") ?: return false
            val routinesRes = apiRequest(snap, "GET", "/api/v1/routines") ?: return false
            val loads = fetchLoads(snap)

            val today = LocalDate.now()
            val monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
            val sunday = monday.plusDays(6)
            val workoutsRes = apiRequest(
                snap,
                "GET",
                "/api/v1/workouts?from=$monday&to=$sunday&limit=30"
            )
            val weeklyDone = workoutsRes?.optJSONArray("workouts")?.length() ?: 0

            val foldersOut = JSONArray()
            val foldersIn = foldersRes.optJSONArray("folders") ?: JSONArray()
            val folderList = mutableListOf<JSONObject>()
            for (i in 0 until foldersIn.length()) {
                val f = foldersIn.optJSONObject(i) ?: continue
                if (f.optBoolean("is_archived", false)) continue
                folderList.add(f)
            }
            folderList.sortBy { it.optInt("sort_order", 0) }
            for (f in folderList) {
                foldersOut.put(
                    JSONObject()
                        .put("id", f.optString("id"))
                        .put("name", f.optString("name", "Folder"))
                        .put("sortOrder", f.optInt("sort_order", 0))
                )
            }

            val routinesOut = JSONArray()
            val routinesIn = routinesRes.optJSONArray("routines") ?: JSONArray()
            val routineList = mutableListOf<JSONObject>()
            for (i in 0 until routinesIn.length()) {
                val r = routinesIn.optJSONObject(i) ?: continue
                if (r.optBoolean("is_archived", false)) continue
                routineList.add(r)
            }
            routineList.sortBy { it.optInt("sort_order", 0) }

            for (r in routineList) {
                val exOut = JSONArray()
                val exIn = r.optJSONArray("exercises") ?: JSONArray()
                for (i in 0 until exIn.length()) {
                    val ex = exIn.optJSONObject(i) ?: continue
                    val setsOut = JSONArray()
                    val setsIn = ex.optJSONArray("sets") ?: JSONArray()
                    for (j in 0 until setsIn.length()) {
                        val s = setsIn.optJSONObject(j) ?: continue
                        val sObj = JSONObject()
                            .put("setIndex", s.optInt("set_index", j))
                            .put("setType", s.optString("set_type", "normal"))
                        if (s.has("target_weight_kg") && !s.isNull("target_weight_kg")) {
                            sObj.put("weightKg", s.optDouble("target_weight_kg"))
                        }
                        if (s.has("target_reps") && !s.isNull("target_reps")) {
                            sObj.put("reps", s.optInt("target_reps"))
                        }
                        setsOut.put(sObj)
                    }
                    exOut.put(
                        putStartWeight(JSONObject()
                            .put("name", ex.optString("exercise_name", "Exercise"))
                            .put("primaryMuscle", ex.optString("primary_muscle", ""))
                            .put("trackingType", ex.optString("tracking_type", "weight_reps"))
                            .put("restSeconds", if (ex.has("rest_seconds") && !ex.isNull("rest_seconds")) ex.optInt("rest_seconds", 90) else 90)
                            .put("sets", setsOut), ex, loads)
                    )
                }

                val rObj = JSONObject()
                    .put("id", r.optString("id"))
                    .put("name", r.optString("name", "Routine"))
                    .put("exercises", exOut)
                if (r.has("folder_id") && !r.isNull("folder_id")) {
                    rObj.put("folderId", r.optString("folder_id"))
                } else {
                    rObj.put("folderId", JSONObject.NULL)
                }
                routinesOut.put(rObj)
            }

            val catalog = JSONObject()
                .put("syncedAt", Instant.now().toString())
                .put("weightUnit", snap.weightUnit)
                .put("weeklyWorkoutsDone", weeklyDone)
                .put("weeklyWorkoutsGoal", 3)
                .put("folders", foldersOut)
                .put("routines", routinesOut)

            pushRoutinesCatalog(context, catalog.toString())
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun startWorkoutFromApi(context: Context, routineId: String?, title: String?): Boolean {
        val snap = WidgetDataStore.load(context)
        if (!snap.hasCredentials) return false
        return try {
            val body = JSONObject()
            if (!routineId.isNullOrBlank()) {
                body.put("routine_id", routineId)
            } else {
                body.put("routine_id", JSONObject.NULL)
            }
            if (!title.isNullOrBlank()) {
                body.put("title", title)
            }
            val res = apiRequest(snap, "POST", "/api/v1/workouts/active", body) ?: return false
            val workout = res.optJSONObject("workout") ?: return false
            WearSessionBuffer.clear()
            val payload = workoutJsonToWearPayload(workout, snap.weightUnit, fetchLoads(snap))
            pushWorkoutState(context, payload.toString())
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun completeSetFromApi(
        context: Context,
        exerciseIndex: Int,
        setIndex: Int,
        weightKg: Double?,
        reps: Int?,
        completed: Boolean
    ): Boolean {
        val snap = WidgetDataStore.load(context)
        if (!snap.hasCredentials) return false
        return try {
            val activeRes = apiRequest(snap, "GET", "/api/v1/workouts/active") ?: return false
            val workout = activeRes.optJSONObject("workout") ?: return false
            val workoutId = workout.optString("id", "")
            if (workoutId.isBlank()) return false

            val exercisesIn = workout.optJSONArray("exercises") ?: return false
            val exObj = exercisesIn.optJSONObject(exerciseIndex) ?: return false
            val setsIn = exObj.optJSONArray("sets") ?: return false
            val setObj = setsIn.optJSONObject(setIndex) ?: return false

            if (weightKg != null) setObj.put("weight_kg", weightKg)
            if (reps != null) setObj.put("reps", reps)
            setObj.put("is_completed", completed)
            if (completed) {
                setObj.put("completed_at", Instant.now().toString())
            } else {
                setObj.put("completed_at", JSONObject.NULL)
            }

            val putBody = serializeActiveWorkoutForPut(workout)
            val updatedRes = apiRequest(snap, "PUT", "/api/v1/workouts/active/$workoutId", putBody)
            val updatedWorkout = updatedRes?.optJSONObject("workout") ?: workout
            val payload = workoutJsonToWearPayload(updatedWorkout, snap.weightUnit, fetchLoads(snap))
            pushWorkoutState(context, payload.toString())
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun finishWorkoutFromApi(context: Context, requestedWorkoutId: String?): Boolean {
        val snap = WidgetDataStore.load(context)
        if (!snap.hasCredentials) return false
        return try {
            val activeRes = apiRequest(snap, "GET", "/api/v1/workouts/active") ?: return false
            val workout = activeRes.optJSONObject("workout")
            val workoutId = workout?.optString("id", "")?.takeIf { it.isNotBlank() }
                ?: requestedWorkoutId?.takeIf { it.isNotBlank() && !it.startsWith("pending-") }
                ?: return false

            val body = if (workout != null) serializeActiveWorkoutForPut(workout) else JSONObject()
            val startTimeStr = workout?.optString("start_time", "")
            val elapsedSec = try {
                if (!startTimeStr.isNullOrBlank()) {
                    Duration.between(Instant.parse(startTimeStr), Instant.now()).seconds.coerceAtLeast(1L)
                } else {
                    1L
                }
            } catch (_: Exception) {
                1L
            }
            body.put("duration_seconds", elapsedSec)
            body.put("update_routine", false)

            val hr = WearSessionBuffer.getHeartRateSnapshotRaw()
            if (hr.samples.isNotEmpty()) {
                val samplesArr = JSONArray()
                for (s in hr.samples) {
                    samplesArr.put(JSONObject().put("timestamp", s.timestamp).put("bpm", s.bpm))
                }
                body.put("heart_rate_samples", samplesArr)
            }
            if (hr.activeCaloriesKcal > 0.0) {
                body.put("active_calories_kcal", Math.round(hr.activeCaloriesKcal))
            }
            if (!hr.deviceName.isNullOrBlank()) {
                body.put("wear_device_name", hr.deviceName)
            }

            apiRequest(snap, "POST", "/api/v1/workouts/active/$workoutId/finish", body)
            WearSessionBuffer.clear()
            pushWorkoutFinished(context, workoutId)
            syncRoutinesFromApi(context)
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun discardWorkoutFromApi(context: Context, requestedWorkoutId: String?): Boolean {
        val snap = WidgetDataStore.load(context)
        if (!snap.hasCredentials) return false
        return try {
            var workoutId = requestedWorkoutId?.takeIf { it.isNotBlank() && !it.startsWith("pending-") }
            if (workoutId == null) {
                val activeRes = apiRequest(snap, "GET", "/api/v1/workouts/active")
                workoutId = activeRes?.optJSONObject("workout")?.optString("id", "")?.takeIf { it.isNotBlank() }
            }
            if (workoutId != null) {
                apiRequest(snap, "DELETE", "/api/v1/workouts/active/$workoutId")
            }
            WearSessionBuffer.clear()
            pushWorkoutFinished(context, workoutId ?: "")
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun serializeActiveWorkoutForPut(workout: JSONObject): JSONObject {
        val out = JSONObject()
            .put("title", workout.optString("title", "Workout"))
            .put("start_time", workout.optString("start_time", Instant.now().toString()))
        if (workout.has("description") && !workout.isNull("description")) {
            out.put("description", workout.optString("description"))
        } else {
            out.put("description", JSONObject.NULL)
        }
        val exOut = JSONArray()
        val exIn = workout.optJSONArray("exercises") ?: JSONArray()
        for (i in 0 until exIn.length()) {
            val ex = exIn.optJSONObject(i) ?: continue
            val setsOut = JSONArray()
            val setsIn = ex.optJSONArray("sets") ?: JSONArray()
            for (j in 0 until setsIn.length()) {
                val s = setsIn.optJSONObject(j) ?: continue
                val sObj = JSONObject()
                    .put("set_index", j)
                    .put("set_type", s.optString("set_type", "normal"))
                    .put("is_completed", s.optBoolean("is_completed", false))
                copyNullableDouble(s, sObj, "weight_kg")
                copyNullableInt(s, sObj, "reps")
                copyNullableDouble(s, sObj, "distance_km")
                copyNullableInt(s, sObj, "duration_seconds")
                copyNullableDouble(s, sObj, "rpe")
                if (s.has("completed_at") && !s.isNull("completed_at")) {
                    sObj.put("completed_at", s.optString("completed_at"))
                } else {
                    sObj.put("completed_at", JSONObject.NULL)
                }
                setsOut.put(sObj)
            }
            val exObj = JSONObject()
                .put("exercise_id", ex.optString("exercise_id"))
                .put("order_index", i)
                .put("sets", setsOut)
            if (ex.has("superset_id") && !ex.isNull("superset_id")) exObj.put("superset_id", ex.optInt("superset_id"))
            else exObj.put("superset_id", JSONObject.NULL)
            if (ex.has("rest_seconds") && !ex.isNull("rest_seconds")) exObj.put("rest_seconds", ex.optInt("rest_seconds"))
            else exObj.put("rest_seconds", JSONObject.NULL)
            if (ex.has("notes") && !ex.isNull("notes")) exObj.put("notes", ex.optString("notes"))
            else exObj.put("notes", JSONObject.NULL)
            exOut.put(exObj)
        }
        out.put("exercises", exOut)
        return out
    }

    private fun copyNullableDouble(src: JSONObject, dst: JSONObject, key: String) {
        if (src.has(key) && !src.isNull(key)) dst.put(key, src.optDouble(key))
        else dst.put(key, JSONObject.NULL)
    }

    private fun copyNullableInt(src: JSONObject, dst: JSONObject, key: String) {
        if (src.has(key) && !src.isNull(key)) dst.put(key, src.optInt(key))
        else dst.put(key, JSONObject.NULL)
    }

    /** Saved starting weights by exercise id; null when they could not be loaded. */
    private fun fetchLoads(snap: WidgetSnapshot): JSONObject? =
        apiRequest(snap, "GET", "/api/v1/exercises/loads")?.optJSONObject("loads")

    /** Leaves the field out when unknown, so the watch keeps the value it already has. */
    private fun putStartWeight(dst: JSONObject, ex: JSONObject, loads: JSONObject?): JSONObject {
        if (loads == null) return dst
        val counts = ex.optString("tracking_type", "weight_reps") == "weight_reps"
        val kg = if (counts) loads.optJSONObject(ex.optString("exercise_id"))?.optDouble("start_weight_kg", 0.0) ?: 0.0 else 0.0
        return dst.put("startWeightKg", kg)
    }

    private fun workoutJsonToWearPayload(workout: JSONObject, weightUnit: String, loads: JSONObject?): JSONObject {
        val exIn = workout.optJSONArray("exercises") ?: JSONArray()
        var currentExIdx = 0
        var currentSetIdx = 0
        var foundIncomplete = false

        val exOut = JSONArray()
        for (i in 0 until exIn.length()) {
            val ex = exIn.optJSONObject(i) ?: continue
            val prevIn = ex.optJSONArray("previous_sets") ?: JSONArray()
            val setsIn = ex.optJSONArray("sets") ?: JSONArray()
            val setsOut = JSONArray()
            for (j in 0 until setsIn.length()) {
                val s = setsIn.optJSONObject(j) ?: continue
                val completed = s.optBoolean("is_completed", false)
                if (!foundIncomplete && !completed) {
                    currentExIdx = i
                    currentSetIdx = j
                    foundIncomplete = true
                }
                val sObj = JSONObject()
                    .put("setIndex", j)
                    .put("setType", s.optString("set_type", "normal"))
                    .put("isCompleted", completed)
                if (s.has("weight_kg") && !s.isNull("weight_kg")) sObj.put("weightKg", s.optDouble("weight_kg"))
                if (s.has("reps") && !s.isNull("reps")) sObj.put("reps", s.optInt("reps"))
                val prev = prevIn.optJSONObject(j)
                if (prev != null) {
                    if (prev.has("weight_kg") && !prev.isNull("weight_kg")) sObj.put("previousWeightKg", prev.optDouble("weight_kg"))
                    if (prev.has("reps") && !prev.isNull("reps")) sObj.put("previousReps", prev.optInt("reps"))
                }
                setsOut.put(sObj)
            }
            exOut.put(
                putStartWeight(JSONObject()
                    .put("name", ex.optString("exercise_name", "Exercise"))
                    .put("primaryMuscle", ex.optString("primary_muscle", ""))
                    .put("trackingType", ex.optString("tracking_type", "weight_reps"))
                    .put("restSeconds", if (ex.has("rest_seconds") && !ex.isNull("rest_seconds")) ex.optInt("rest_seconds", 90) else 90)
                    .put("sets", setsOut), ex, loads)
            )
        }

        return JSONObject()
            .put("workoutId", workout.optString("id"))
            .put("title", workout.optString("title", "Workout"))
            .put("startTime", workout.optString("start_time", Instant.now().toString()))
            .put("weightUnit", weightUnit)
            .put("currentExerciseIndex", currentExIdx)
            .put("currentSetIndex", currentSetIdx)
            .put("restTimerEndsAt", JSONObject.NULL)
            .put("restTimerTotalSeconds", JSONObject.NULL)
            .put("exercises", exOut)
    }

    private fun apiRequest(
        snap: WidgetSnapshot,
        method: String,
        path: String,
        body: JSONObject? = null
    ): JSONObject? {
        val base = snap.apiBaseUrl.trimEnd('/')
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("$base$path").openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 10_000
                readTimeout = 15_000
                setRequestProperty("Authorization", "Bearer ${snap.authToken}")
                setRequestProperty("Accept", "application/json")
                if (body != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                }
            }
            if (body != null) {
                OutputStreamWriter(conn.outputStream, StandardCharsets.UTF_8).use { writer ->
                    writer.write(body.toString())
                    writer.flush()
                }
            }
            val code = conn.responseCode
            if (code !in 200..299) return null
            val text = BufferedReader(InputStreamReader(conn.inputStream, StandardCharsets.UTF_8)).use { it.readText() }
            if (text.isBlank()) JSONObject() else JSONObject(text)
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }
}
