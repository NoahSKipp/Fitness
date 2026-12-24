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
    val previousWeightKg: Double? = null,
    val previousReps: Int? = null,
    val isCompleted: Boolean
) {
    /** Until you change it, a set starts from last time's numbers, as on the phone. */
    fun shownWeightKg(startWeightKg: Double): Double? =
        weightKg ?: previousWeightKg ?: startWeightKg.takeIf { it > 0.0 }

    val shownReps: Int? get() = reps ?: previousReps
}

data class WearExerciseItem(
    val name: String,
    val primaryMuscle: String,
    val trackingType: String,
    val restSeconds: Int,
    /** What the machine or bar weighs. Set weights are totals; the screen shows what is added on top. */
    val startWeightKg: Double = 0.0,
    val sets: List<WearSetItem>
)

data class WearWorkoutState(
    val workoutId: String,
    val title: String,
    val startTime: String,
    val weightUnit: String = "kg",
    val selectedExerciseIndex: Int,
    val selectedSetIndex: Int,
    val restTimerEndsAt: Long?,
    val restTimerTotalSeconds: Int?,
    val exercises: List<WearExerciseItem>
)

data class WearRoutineFolder(
    val id: String,
    val name: String,
    val sortOrder: Int
)

data class WearRoutineSet(
    val setIndex: Int,
    val setType: String,
    val weightKg: Double?,
    val reps: Int?
)

data class WearRoutineExercise(
    val name: String,
    val primaryMuscle: String,
    val trackingType: String,
    val restSeconds: Int,
    val startWeightKg: Double = 0.0,
    val sets: List<WearRoutineSet>
)

data class WearRoutineItem(
    val id: String,
    val folderId: String?,
    val name: String,
    val exercises: List<WearRoutineExercise>
)

data class WearRoutinesCatalog(
    val syncedAt: String,
    val weightUnit: String,
    val weeklyWorkoutsDone: Int,
    val weeklyWorkoutsGoal: Int,
    val folders: List<WearRoutineFolder>,
    val routines: List<WearRoutineItem>
)

object WearWorkoutRepository {
    private const val PREFS_NAME = "anvil_wear_cache"
    private const val KEY_CATALOG_JSON = "routines_catalog_json"

    private val _workout = MutableStateFlow<WearWorkoutState?>(null)
    val workout: StateFlow<WearWorkoutState?> = _workout.asStateFlow()

    // Where the phone said "current set" last time. When it changes the phone moved on (e.g. a set was
    // completed there), so the watch follows instead of staying on a stale set.
    private var lastPhoneExIdx = -1
    private var lastPhoneSetIdx = -1

    private val _catalog = MutableStateFlow<WearRoutinesCatalog?>(null)
    val catalog: StateFlow<WearRoutinesCatalog?> = _catalog.asStateFlow()

    private val _isSyncingCatalog = MutableStateFlow(false)
    val isSyncingCatalog: StateFlow<Boolean> = _isSyncingCatalog.asStateFlow()

    private val _liveBpm = MutableStateFlow<Int?>(null)
    val liveBpm: StateFlow<Int?> = _liveBpm.asStateFlow()

    private val _activeCalories = MutableStateFlow(0.0)
    val activeCalories: StateFlow<Double> = _activeCalories.asStateFlow()

    fun loadCachedCatalog(context: Context) {
        if (_catalog.value != null) return
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_CATALOG_JSON, null) ?: return
        parseRoutinesCatalogJson(context, raw, persist = false)
    }

    private fun saveCachedCatalog(context: Context, json: String) {
        try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_CATALOG_JSON, json).apply()
        } catch (_: Exception) {
            // non-fatal
        }
    }

    fun parseRoutinesCatalogJson(context: Context?, json: String, persist: Boolean = true) {
        val obj = try {
            JSONObject(json)
        } catch (_: Exception) {
            _isSyncingCatalog.value = false
            return
        }

        val folders = mutableListOf<WearRoutineFolder>()
        val fArr = obj.optJSONArray("folders")
        if (fArr != null) {
            for (i in 0 until fArr.length()) {
                val f = fArr.optJSONObject(i) ?: continue
                folders.add(
                    WearRoutineFolder(
                        id = f.optString("id"),
                        name = f.optString("name", "Folder"),
                        sortOrder = f.optInt("sortOrder", i)
                    )
                )
            }
        }
        folders.sortBy { it.sortOrder }

        val routines = mutableListOf<WearRoutineItem>()
        val rArr = obj.optJSONArray("routines")
        if (rArr != null) {
            for (i in 0 until rArr.length()) {
                val r = rArr.optJSONObject(i) ?: continue
                val exList = mutableListOf<WearRoutineExercise>()
                val exArr = r.optJSONArray("exercises")
                if (exArr != null) {
                    for (j in 0 until exArr.length()) {
                        val ex = exArr.optJSONObject(j) ?: continue
                        val setList = mutableListOf<WearRoutineSet>()
                        val sArr = ex.optJSONArray("sets")
                        if (sArr != null) {
                            for (k in 0 until sArr.length()) {
                                val s = sArr.optJSONObject(k) ?: continue
                                setList.add(
                                    WearRoutineSet(
                                        setIndex = s.optInt("setIndex", k),
                                        setType = s.optString("setType", "normal"),
                                        weightKg = if (s.has("weightKg") && !s.isNull("weightKg")) s.optDouble("weightKg") else null,
                                        reps = if (s.has("reps") && !s.isNull("reps")) s.optInt("reps") else null
                                    )
                                )
                            }
                        }
                        exList.add(
                            WearRoutineExercise(
                                name = ex.optString("name", "Exercise"),
                                primaryMuscle = ex.optString("primaryMuscle", ""),
                                trackingType = ex.optString("trackingType", "weight_reps"),
                                restSeconds = ex.optInt("restSeconds", 90),
                                startWeightKg = ex.optDouble("startWeightKg", 0.0),
                                sets = setList
                            )
                        )
                    }
                }
                val folderId = if (r.has("folderId") && !r.isNull("folderId")) {
                    r.optString("folderId").takeIf { it.isNotBlank() }
                } else {
                    null
                }
                routines.add(
                    WearRoutineItem(
                        id = r.optString("id"),
                        folderId = folderId,
                        name = r.optString("name", "Routine"),
                        exercises = exList
                    )
                )
            }
        }

        val parsed = WearRoutinesCatalog(
            syncedAt = obj.optString("syncedAt", Instant.now().toString()),
            weightUnit = obj.optString("weightUnit", "kg"),
            weeklyWorkoutsDone = obj.optInt("weeklyWorkoutsDone", 0),
            weeklyWorkoutsGoal = obj.optInt("weeklyWorkoutsGoal", 3).coerceAtLeast(1),
            folders = folders,
            routines = routines
        )
        _catalog.value = parsed
        _isSyncingCatalog.value = false
        if (persist && context != null) {
            saveCachedCatalog(context, json)
        }
    }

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
                        val weightKg = if (sObj.has("weightKg") && !sObj.isNull("weightKg")) sObj.optDouble("weightKg") else null
                        val reps = if (sObj.has("reps") && !sObj.isNull("reps")) sObj.optInt("reps") else null
                        val prevWeightKg = if (sObj.has("previousWeightKg") && !sObj.isNull("previousWeightKg")) sObj.optDouble("previousWeightKg") else null
                        val prevReps = if (sObj.has("previousReps") && !sObj.isNull("previousReps")) sObj.optInt("previousReps") else null
                        sets.add(
                            WearSetItem(
                                setIndex = sObj.optInt("setIndex", j),
                                setType = sObj.optString("setType", "normal"),
                                weightKg = weightKg,
                                reps = reps,
                                previousWeightKg = prevWeightKg,
                                previousReps = prevReps,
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
                        startWeightKg = if (exObj.has("startWeightKg")) {
                            exObj.optDouble("startWeightKg", 0.0)
                        } else {
                            // The phone could not load it: keep what we had for this exercise
                            _workout.value?.exercises?.getOrNull(i)?.takeIf { it.name == exObj.optString("name") }?.startWeightKg ?: 0.0
                        },
                        sets = sets
                    )
                )
            }
        }

        val prev = _workout.value
        val wasOptimistic = prev?.workoutId?.startsWith("pending-") == true
        val sameWorkout = prev?.workoutId == workoutId || wasOptimistic
        if (!sameWorkout) {
            _activeCalories.value = 0.0
        }

        val rawExIdx = obj.optInt("currentExerciseIndex", 0)
        val rawSetIdx = obj.optInt("currentSetIndex", 0)
        val phoneMoved = rawExIdx != lastPhoneExIdx || rawSetIdx != lastPhoneSetIdx
        lastPhoneExIdx = rawExIdx
        lastPhoneSetIdx = rawSetIdx
        val keepWatchPosition = sameWorkout && prev != null && !phoneMoved
        val chosenExIdx = (if (keepWatchPosition && prev != null) prev.selectedExerciseIndex else rawExIdx)
            .coerceIn(0, (exercises.size - 1).coerceAtLeast(0))
        val maxSet = (exercises.getOrNull(chosenExIdx)?.sets?.size ?: 1) - 1
        val chosenSetIdx = (if (keepWatchPosition && prev != null) prev.selectedSetIndex else rawSetIdx)
            .coerceIn(0, maxSet.coerceAtLeast(0))

        val restEndsAt = if (obj.has("restTimerEndsAt") && !obj.isNull("restTimerEndsAt")) {
            obj.optLong("restTimerEndsAt")
        } else if (wasOptimistic) {
            prev?.restTimerEndsAt
        } else {
            null
        }
        val restTotal = if (obj.has("restTimerTotalSeconds") && !obj.isNull("restTimerTotalSeconds")) {
            obj.optInt("restTimerTotalSeconds")
        } else if (wasOptimistic) {
            prev?.restTimerTotalSeconds
        } else {
            null
        }

        val weightUnit = obj.optString("weightUnit", _catalog.value?.weightUnit ?: "kg")

        _workout.value = WearWorkoutState(
            workoutId = workoutId,
            title = obj.optString("title", "Workout"),
            startTime = obj.optString("startTime", Instant.now().toString()),
            weightUnit = weightUnit,
            selectedExerciseIndex = chosenExIdx,
            selectedSetIndex = chosenSetIdx,
            restTimerEndsAt = restEndsAt,
            restTimerTotalSeconds = restTotal,
            exercises = exercises
        )
    }

    fun startRoutineOptimistically(routine: WearRoutineItem) {
        val unit = _catalog.value?.weightUnit ?: "kg"
        val exercises = routine.exercises.map { ex ->
            WearExerciseItem(
                name = ex.name,
                primaryMuscle = ex.primaryMuscle,
                trackingType = ex.trackingType,
                restSeconds = ex.restSeconds,
                startWeightKg = ex.startWeightKg,
                sets = ex.sets.mapIndexed { idx, s ->
                    WearSetItem(
                        setIndex = idx,
                        setType = s.setType,
                        weightKg = s.weightKg,
                        reps = s.reps,
                        previousWeightKg = s.weightKg,
                        previousReps = s.reps,
                        isCompleted = false
                    )
                }
            )
        }
        _activeCalories.value = 0.0
        _workout.value = WearWorkoutState(
            workoutId = "pending-${System.currentTimeMillis()}",
            title = routine.name,
            startTime = Instant.now().toString(),
            weightUnit = unit,
            selectedExerciseIndex = 0,
            selectedSetIndex = 0,
            restTimerEndsAt = null,
            restTimerTotalSeconds = null,
            exercises = exercises
        )
    }

    fun startEmptyWorkoutOptimistically() {
        val unit = _catalog.value?.weightUnit ?: "kg"
        _activeCalories.value = 0.0
        _workout.value = WearWorkoutState(
            workoutId = "pending-${System.currentTimeMillis()}",
            title = "Quick Workout",
            startTime = Instant.now().toString(),
            weightUnit = unit,
            selectedExerciseIndex = 0,
            selectedSetIndex = 0,
            restTimerEndsAt = null,
            restTimerTotalSeconds = null,
            exercises = emptyList()
        )
    }

    fun selectExercise(delta: Int) {
        val w = _workout.value ?: return
        if (w.exercises.isEmpty()) return
        val nextIdx = (w.selectedExerciseIndex + delta).coerceIn(0, w.exercises.lastIndex)
        selectExerciseAt(nextIdx)
    }

    fun selectExerciseAt(index: Int) {
        val w = _workout.value ?: return
        if (w.exercises.isEmpty()) return
        val nextIdx = index.coerceIn(0, w.exercises.lastIndex)
        val firstIncomplete = w.exercises[nextIdx].sets.indexOfFirst { !it.isCompleted }.let {
            if (it >= 0) it else 0
        }
        _workout.value = w.copy(selectedExerciseIndex = nextIdx, selectedSetIndex = firstIncomplete)
    }

    /** Step through sets; rolls over into the previous/next exercise at either end. */
    fun stepSet(delta: Int) {
        val w = _workout.value ?: return
        if (w.exercises.isEmpty()) return
        var ex = w.selectedExerciseIndex
        var set = w.selectedSetIndex + delta
        if (set < 0) {
            if (ex == 0) return
            ex -= 1
            set = (w.exercises[ex].sets.size - 1).coerceAtLeast(0)
        } else if (set > w.exercises[ex].sets.lastIndex) {
            if (ex == w.exercises.lastIndex) return
            ex += 1
            set = 0
        }
        _workout.value = w.copy(selectedExerciseIndex = ex, selectedSetIndex = set)
    }

    fun adjustCurrentSet(weightDeltaKg: Double, repsDelta: Int) {
        val w = _workout.value ?: return
        val ex = w.exercises.getOrNull(w.selectedExerciseIndex) ?: return
        val set = ex.sets.getOrNull(w.selectedSetIndex) ?: return
        val updatedWeight = if (weightDeltaKg == 0.0) set.weightKg
            else ((set.shownWeightKg(ex.startWeightKg) ?: 0.0) + weightDeltaKg).coerceAtLeast(ex.startWeightKg)
        val updatedReps = if (repsDelta == 0) set.reps else ((set.shownReps ?: 0) + repsDelta).coerceAtLeast(0)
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
        newSets[sIdx] = set.copy(
            weightKg = set.shownWeightKg(ex.startWeightKg),
            reps = set.shownReps,
            isCompleted = true
        )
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

    fun setSyncingCatalog(syncing: Boolean) {
        _isSyncingCatalog.value = syncing
    }

    fun clearWorkout() {
        lastPhoneExIdx = -1
        lastPhoneSetIdx = -1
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

    suspend fun requestRoutinesSync(context: Context) {
        _isSyncingCatalog.value = true
        sendToPhone(context, "/anvil/watch/request_sync", JSONObject())
    }

    suspend fun sendStartWorkout(context: Context, routineId: String?, title: String?) {
        val json = JSONObject().apply {
            if (!routineId.isNullOrBlank()) put("routineId", routineId)
            if (!title.isNullOrBlank()) put("title", title)
        }
        sendToPhone(context, "/anvil/watch/start_workout", json)
    }

    suspend fun sendFinishWorkout(context: Context, workoutId: String) {
        val json = JSONObject().apply { put("workoutId", workoutId) }
        sendToPhone(context, "/anvil/watch/finish_workout", json)
    }

    suspend fun sendDiscardWorkout(context: Context, workoutId: String) {
        val json = JSONObject().apply { put("workoutId", workoutId) }
        sendToPhone(context, "/anvil/watch/discard_workout", json)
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
