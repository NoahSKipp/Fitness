package com.anvil.wear

import android.content.Context
import android.os.Build
import com.google.android.gms.wearable.Wearable
import java.nio.charset.StandardCharsets
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.tasks.await
import org.json.JSONObject

data class WearSetItem(
    val setIndex: Int,
    val setType: String,
    val weightKg: Double?,
    val reps: Int?,
    val isCompleted: Boolean
)

data class WearExerciseItem(
    val name: String,
    val primaryMuscle: String,
    val trackingType: String,
    val restSeconds: Int,
    val sets: List<WearSetItem>
)

data class WearWorkoutState(
    val workoutId: String,
    val title: String,
    val startTime: String,
    val selectedExerciseIndex: Int,
    val selectedSetIndex: Int,
    val restTimerEndsAt: Long?,
    val restTimerTotalSeconds: Int?,
    val exercises: List<WearExerciseItem>
)

object WearWorkoutRepository {
    private val _workout = MutableStateFlow<WearWorkoutState?>(null)
    val workout: StateFlow<WearWorkoutState?> = _workout.asStateFlow()

    private val _liveBpm = MutableStateFlow<Int?>(null)
    val liveBpm: StateFlow<Int?> = _liveBpm.asStateFlow()

    private val _activeCalories = MutableStateFlow(0.0)
    val activeCalories: StateFlow<Double> = _activeCalories.asStateFlow()

    fun parseStateJson(json: String) {
        val obj = try {
            JSONObject(json)
        } catch (_: Exception) {
            return
        }
        val workoutId = obj.optString("workoutId", "")
        if (workoutId.isBlank()) return

        val exercisesArr = obj.optJSONArray("exercises")
        val exercises = mutableListOf<WearExerciseItem>()
        if (exercisesArr != null) {
            for (i in 0 until exercisesArr.length()) {
                val exObj = exercisesArr.optJSONObject(i) ?: continue
                val setsArr = exObj.optJSONArray("sets")
                val sets = mutableListOf<WearSetItem>()
                if (setsArr != null) {
                    for (j in 0 until setsArr.length()) {
                        val sObj = setsArr.optJSONObject(j) ?: continue
                        val weightKg = if (sObj.has("weightKg") && !sObj.isNull("weightKg")) {
                            sObj.optDouble("weightKg")
                        } else {
                            null
                        }
                        val reps = if (sObj.has("reps") && !sObj.isNull("reps")) {
                            sObj.optInt("reps")
                        } else {
                            null
                        }
                        sets.add(
                            WearSetItem(
                                setIndex = sObj.optInt("setIndex", j),
                                setType = sObj.optString("setType", "normal"),
                                weightKg = weightKg,
                                reps = reps,
                                isCompleted = sObj.optBoolean("isCompleted", false)
                            )
                        )
                    }
                }
                exercises.add(
                    WearExerciseItem(
                        name = exObj.optString("name", "Exercise"),
                        primaryMuscle = exObj.optString("primaryMuscle", ""),
                        trackingType = exObj.optString("trackingType", "weight_reps"),
                        restSeconds = exObj.optInt("restSeconds", 90),
                        sets = sets
                    )
                )
            }
        }

        val currentExIdx = obj.optInt("currentExerciseIndex", 0)
            .coerceIn(0, (exercises.size - 1).coerceAtLeast(0))
        val maxSet = (exercises.getOrNull(currentExIdx)?.sets?.size ?: 1) - 1
        val currentSetIdx = obj.optInt("currentSetIndex", 0)
            .coerceIn(0, maxSet.coerceAtLeast(0))

        val restEndsAt = if (obj.has("restTimerEndsAt") && !obj.isNull("restTimerEndsAt")) {
            obj.optLong("restTimerEndsAt")
        } else {
            null
        }
        val restTotal = if (obj.has("restTimerTotalSeconds") && !obj.isNull("restTimerTotalSeconds")) {
            obj.optInt("restTimerTotalSeconds")
        } else {
            null
        }

        val prev = _workout.value
        val sameWorkout = prev?.workoutId == workoutId
        if (!sameWorkout) {
            _activeCalories.value = 0.0
        }

        _workout.value = WearWorkoutState(
            workoutId = workoutId,
            title = obj.optString("title", "Workout"),
            startTime = obj.optString("startTime", Instant.now().toString()),
            selectedExerciseIndex = currentExIdx,
            selectedSetIndex = currentSetIdx,
            restTimerEndsAt = restEndsAt,
            restTimerTotalSeconds = restTotal,
            exercises = exercises
        )
    }

    fun selectExercise(delta: Int) {
        val w = _workout.value ?: return
        if (w.exercises.isEmpty()) return
        val nextIdx = (w.selectedExerciseIndex + delta).coerceIn(0, w.exercises.lastIndex)
        val firstIncomplete = w.exercises[nextIdx].sets.indexOfFirst { !it.isCompleted }.let {
            if (it >= 0) it else 0
        }
        _workout.value = w.copy(selectedExerciseIndex = nextIdx, selectedSetIndex = firstIncomplete)
    }

    fun adjustCurrentSet(weightDeltaKg: Double, repsDelta: Int) {
        val w = _workout.value ?: return
        val ex = w.exercises.getOrNull(w.selectedExerciseIndex) ?: return
        val set = ex.sets.getOrNull(w.selectedSetIndex) ?: return
        val updatedWeight = ((set.weightKg ?: 0.0) + weightDeltaKg).coerceAtLeast(0.0)
        val updatedReps = ((set.reps ?: 0) + repsDelta).coerceAtLeast(0)
        val newSets = ex.sets.toMutableList()
        newSets[w.selectedSetIndex] = set.copy(weightKg = updatedWeight, reps = updatedReps)
        val newExercises = w.exercises.toMutableList()
        newExercises[w.selectedExerciseIndex] = ex.copy(sets = newSets)
        _workout.value = w.copy(exercises = newExercises)
    }

    fun markCurrentSetCompletedLocal(): Pair<Int, Int>? {
        val w = _workout.value ?: return null
        val exIdx = w.selectedExerciseIndex
        val sIdx = w.selectedSetIndex
        val ex = w.exercises.getOrNull(exIdx) ?: return null
        val set = ex.sets.getOrNull(sIdx) ?: return null

        val newSets = ex.sets.toMutableList()
        newSets[sIdx] = set.copy(isCompleted = true)
        val newExercises = w.exercises.toMutableList()
        newExercises[exIdx] = ex.copy(sets = newSets)

        val nextSet = newSets.indexOfFirst { !it.isCompleted }.let { if (it >= 0) it else sIdx }
        val restEnd = if (ex.restSeconds > 0) System.currentTimeMillis() + ex.restSeconds * 1000L else null
        _workout.value = w.copy(
            exercises = newExercises,
            selectedSetIndex = nextSet,
            restTimerEndsAt = restEnd,
            restTimerTotalSeconds = if (restEnd != null) ex.restSeconds else null
        )
        return exIdx to sIdx
    }

    fun adjustRestLocal(deltaSeconds: Int) {
        val w = _workout.value ?: return
        val ends = w.restTimerEndsAt ?: return
        val newEnds = (ends + deltaSeconds * 1000L).coerceAtLeast(System.currentTimeMillis())
        val remaining = ((newEnds - System.currentTimeMillis()) / 1000L).toInt()
        _workout.value = w.copy(
            restTimerEndsAt = newEnds,
            restTimerTotalSeconds = maxOf(w.restTimerTotalSeconds ?: remaining, remaining)
        )
    }

    fun skipRestLocal() {
        val w = _workout.value ?: return
        _workout.value = w.copy(restTimerEndsAt = null, restTimerTotalSeconds = null)
    }

    fun updateLiveHeartRate(bpm: Int, calories: Double) {
        _liveBpm.value = bpm
        _activeCalories.value = calories
    }

    fun clearWorkout() {
        _workout.value = null
        _liveBpm.value = null
        _activeCalories.value = 0.0
    }

    private suspend fun sendToPhone(context: Context, path: String, payload: JSONObject) {
        try {
            val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
            val nodes = Wearable.getNodeClient(context).connectedNodes.await()
            for (node in nodes) {
                try {
                    Wearable.getMessageClient(context).sendMessage(node.id, path, bytes).await()
                } catch (_: Exception) {
                    // ignore per-node failure
                }
            }
        } catch (_: Exception) {
            // ignore when phone disconnected
        }
    }

    suspend fun sendSetCompleted(
        context: Context,
        workoutId: String,
        exerciseIndex: Int,
        setIndex: Int,
        weightKg: Double?,
        reps: Int?
    ) {
        val json = JSONObject().apply {
            put("workoutId", workoutId)
            put("exerciseIndex", exerciseIndex)
            put("setIndex", setIndex)
            if (weightKg != null) put("weightKg", weightKg)
            if (reps != null) put("reps", reps)
            put("completed", true)
        }
        sendToPhone(context, "/anvil/watch/set_complete", json)
    }

    suspend fun sendRestAction(context: Context, action: String) {
        val json = JSONObject().apply { put("action", action) }
        sendToPhone(context, "/anvil/watch/rest_action", json)
    }

    suspend fun sendHeartRate(context: Context, bpm: Int, activeCaloriesKcal: Double) {
        val json = JSONObject().apply {
            put("bpm", bpm)
            put("timestamp", Instant.now().toString())
            put("activeCaloriesKcal", activeCaloriesKcal)
            put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
        }
        sendToPhone(context, "/anvil/watch/hr", json)
    }
}
