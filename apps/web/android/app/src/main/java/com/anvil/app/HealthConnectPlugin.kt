package com.anvil.app

import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HydrationRecord
import androidx.health.connect.client.records.MealType
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Mass
import androidx.health.connect.client.units.Volume
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.roundToInt

@CapacitorPlugin(name = "HealthConnect")
class HealthConnectPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val allPermissions: Set<String> = setOf(
        HealthPermission.getReadPermission(StepsRecord::class),
        HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
        HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
        HealthPermission.getReadPermission(DistanceRecord::class),
        HealthPermission.getReadPermission(SleepSessionRecord::class),
        HealthPermission.getReadPermission(RestingHeartRateRecord::class),
        HealthPermission.getReadPermission(WeightRecord::class),
        HealthPermission.getWritePermission(WeightRecord::class),
        HealthPermission.getReadPermission(BodyFatRecord::class),
        HealthPermission.getReadPermission(ExerciseSessionRecord::class),
        HealthPermission.getWritePermission(ExerciseSessionRecord::class),
        HealthPermission.getReadPermission(NutritionRecord::class),
        HealthPermission.getWritePermission(NutritionRecord::class),
        HealthPermission.getReadPermission(HydrationRecord::class),
        HealthPermission.getWritePermission(HydrationRecord::class),
    )

    private fun getClientOrNull(): HealthConnectClient? {
        val status = HealthConnectClient.getSdkStatus(context)
        if (status != HealthConnectClient.SDK_AVAILABLE) return null
        return HealthConnectClient.getOrCreate(context)
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        try {
            val status = HealthConnectClient.getSdkStatus(context)
            val ret = JSObject()
            ret.put("available", status == HealthConnectClient.SDK_AVAILABLE)
            ret.put(
                "status",
                when (status) {
                    HealthConnectClient.SDK_AVAILABLE -> "available"
                    HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update_required"
                    else -> "unavailable"
                }
            )
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("Failed to check Health Connect availability", e)
        }
    }

    @PluginMethod
    override fun checkPermissions(call: PluginCall) {
        scope.launch {
            try {
                val client = getClientOrNull()
                if (client == null) {
                    val ret = JSObject()
                    ret.put("granted", false)
                    ret.put("permissions", JSArray())
                    ret.put("totalRequired", allPermissions.size)
                    call.resolve(ret)
                    return@launch
                }
                val granted = client.permissionController.getGrantedPermissions()
                val arr = JSArray()
                granted.forEach { arr.put(it) }
                val ret = JSObject()
                ret.put("granted", granted.containsAll(allPermissions))
                ret.put("anyGranted", granted.isNotEmpty())
                ret.put("permissions", arr)
                ret.put("totalRequired", allPermissions.size)
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject("Failed to check Health Connect permissions: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    override fun requestPermissions(call: PluginCall) {
        val host = activity as? MainActivity
        if (host == null) {
            call.reject("MainActivity unavailable")
            return
        }
        val status = HealthConnectClient.getSdkStatus(context)
        if (status != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Health Connect is not available on this device")
            return
        }
        host.launchHealthConnectPermissions(allPermissions) { granted ->
            val arr = JSArray()
            granted.forEach { arr.put(it) }
            val ret = JSObject()
            ret.put("granted", granted.containsAll(allPermissions))
            ret.put("anyGranted", granted.isNotEmpty())
            ret.put("permissions", arr)
            ret.put("totalRequired", allPermissions.size)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun openHealthConnectSettings(call: PluginCall) {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                Intent("android.health.connect.action.MANAGE_HEALTH_PERMISSIONS").apply {
                    putExtra(Intent.EXTRA_PACKAGE_NAME, context.packageName)
                }
            } else {
                Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            call.resolve()
        } catch (_: Exception) {
            try {
                val fallback = Intent(
                    Intent.ACTION_VIEW,
                    Uri.parse("market://details?id=com.google.android.apps.healthdata")
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(fallback)
                call.resolve()
            } catch (e: Exception) {
                call.reject("Could not open Health Connect settings", e)
            }
        }
    }

    @PluginMethod
    fun readDailySummary(call: PluginCall) {
        val days = (call.getInt("days") ?: 7).coerceIn(1, 30)
        scope.launch {
            try {
                val client = getClientOrNull()
                if (client == null) {
                    call.reject("Health Connect unavailable")
                    return@launch
                }
                val granted = client.permissionController.getGrantedPermissions()
                val zone = ZoneId.systemDefault()
                val today = LocalDate.now(zone)
                val outDays = JSArray()

                val canSteps = granted.contains(HealthPermission.getReadPermission(StepsRecord::class))
                val canActive = granted.contains(HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class))
                val canTotal = granted.contains(HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class))
                val canDistance = granted.contains(HealthPermission.getReadPermission(DistanceRecord::class))
                val canSleep = granted.contains(HealthPermission.getReadPermission(SleepSessionRecord::class))
                val canRhr = granted.contains(HealthPermission.getReadPermission(RestingHeartRateRecord::class))
                val canWeight = granted.contains(HealthPermission.getReadPermission(WeightRecord::class))
                val canBodyFat = granted.contains(HealthPermission.getReadPermission(BodyFatRecord::class))

                for (offset in (days - 1) downTo 0) {
                    val date = today.minusDays(offset.toLong())
                    val dayStart = date.atStartOfDay(zone).toInstant()
                    val dayEnd = date.plusDays(1).atStartOfDay(zone).toInstant()
                    val range = TimeRangeFilter.between(dayStart, dayEnd)

                    val dayObj = JSObject()
                    dayObj.put("date", date.toString())

                    val metrics = buildSet {
                        if (canSteps) add(StepsRecord.COUNT_TOTAL)
                        if (canActive) add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
                        if (canTotal) add(TotalCaloriesBurnedRecord.ENERGY_TOTAL)
                        if (canDistance) add(DistanceRecord.DISTANCE_TOTAL)
                    }

                    if (metrics.isNotEmpty()) {
                        val agg = client.aggregate(AggregateRequest(metrics = metrics, timeRangeFilter = range))
                        if (canSteps) agg[StepsRecord.COUNT_TOTAL]?.let { dayObj.put("steps", it) }
                        if (canActive) agg[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.let {
                            dayObj.put("active_calories_kcal", it.inKilocalories.roundToInt())
                        }
                        if (canTotal) agg[TotalCaloriesBurnedRecord.ENERGY_TOTAL]?.let {
                            dayObj.put("total_calories_kcal", it.inKilocalories.roundToInt())
                        }
                        if (canDistance) agg[DistanceRecord.DISTANCE_TOTAL]?.let {
                            dayObj.put("distance_m", it.inMeters.roundToInt())
                        }
                    }

                    if (canSleep) {
                        val sleepRange = TimeRangeFilter.between(dayStart.minus(Duration.ofHours(12)), dayEnd)
                        val sleepRes = client.readRecords(
                            ReadRecordsRequest(SleepSessionRecord::class, timeRangeFilter = sleepRange)
                        )
                        val sleepMinutes = sleepRes.records
                            .filter { rec ->
                                val endDate = rec.endTime.atZone(zone).toLocalDate()
                                endDate == date
                            }
                            .sumOf { rec ->
                                Duration.between(rec.startTime, rec.endTime).toMinutes().coerceAtLeast(0L)
                            }
                        if (sleepMinutes > 0L) dayObj.put("sleep_minutes", sleepMinutes)
                    }

                    if (canRhr) {
                        val rhrRes = client.readRecords(
                            ReadRecordsRequest(RestingHeartRateRecord::class, timeRangeFilter = range)
                        )
                        if (rhrRes.records.isNotEmpty()) {
                            val avg = rhrRes.records.map { it.beatsPerMinute }.average().roundToInt()
                            dayObj.put("resting_hr_bpm", avg)
                        }
                    }

                    if (canWeight) {
                        val weightRes = client.readRecords(
                            ReadRecordsRequest(WeightRecord::class, timeRangeFilter = range)
                        )
                        weightRes.records.maxByOrNull { it.time }?.let {
                            dayObj.put("weight_kg", it.weight.inKilograms)
                        }
                    }

                    if (canBodyFat) {
                        val bfRes = client.readRecords(
                            ReadRecordsRequest(BodyFatRecord::class, timeRangeFilter = range)
                        )
                        bfRes.records.maxByOrNull { it.time }?.let {
                            dayObj.put("body_fat_pct", it.percentage.value)
                        }
                    }

                    outDays.put(dayObj)
                }

                val ret = JSObject()
                ret.put("days", outDays)
                ret.put("synced_at", Instant.now().toString())
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject("Failed to read Health Connect summary: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun writeWorkout(call: PluginCall) {
        val title = call.getString("title") ?: "Anvil Workout"
        val startStr = call.getString("startTime")
        val endStr = call.getString("endTime")
        val notes = call.getString("notes")
        val clientId = call.getString("clientRecordId")
        val exerciseTypeStr = call.getString("exerciseType") ?: "strength"
        if (startStr.isNullOrBlank() || endStr.isNullOrBlank()) {
            call.reject("startTime and endTime are required")
            return
        }
        scope.launch {
            try {
                val client = getClientOrNull()
                if (client == null) {
                    call.resolve(JSObject().put("written", false))
                    return@launch
                }
                val startTime = Instant.parse(startStr)
                val endTime = Instant.parse(endStr).let {
                    if (it.isAfter(startTime)) it else startTime.plusSeconds(60)
                }
                val zoneOffset = ZoneId.systemDefault().rules.getOffset(startTime)
                val endZoneOffset = ZoneId.systemDefault().rules.getOffset(endTime)
                val exType = when (exerciseTypeStr.lowercase()) {
                    "running", "cardio" -> ExerciseSessionRecord.EXERCISE_TYPE_RUNNING
                    "other" -> ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT
                    else -> ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING
                }
                val meta = if (!clientId.isNullOrBlank()) {
                    Metadata.manualEntry(clientRecordId = clientId)
                } else {
                    Metadata.manualEntry()
                }
                val record = ExerciseSessionRecord(
                    startTime = startTime,
                    startZoneOffset = zoneOffset,
                    endTime = endTime,
                    endZoneOffset = endZoneOffset,
                    metadata = meta,
                    exerciseType = exType,
                    title = title,
                    notes = notes
                )
                client.insertRecords(listOf(record))
                call.resolve(JSObject().put("written", true))
            } catch (e: Exception) {
                call.reject("Failed to write workout to Health Connect: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun writeNutrition(call: PluginCall) {
        val name = call.getString("name") ?: "Meal"
        val mealSlot = call.getString("mealSlot") ?: "snack"
        val timeStr = call.getString("time")
        val clientId = call.getString("clientRecordId")
        val calories = call.getDouble("calories") ?: 0.0
        val protein = call.getDouble("protein") ?: 0.0
        val carbs = call.getDouble("carbs") ?: 0.0
        val fat = call.getDouble("fat") ?: 0.0
        val fiber = call.getDouble("fiber") ?: 0.0
        val sugar = call.getDouble("sugar") ?: 0.0
        val sodiumMg = call.getDouble("sodiumMg") ?: 0.0

        scope.launch {
            try {
                val client = getClientOrNull()
                if (client == null) {
                    call.resolve(JSObject().put("written", false))
                    return@launch
                }
                val startTime = if (!timeStr.isNullOrBlank()) Instant.parse(timeStr) else Instant.now()
                val endTime = startTime.plusSeconds(60)
                val offset = ZoneId.systemDefault().rules.getOffset(startTime)
                val mealType = when (mealSlot.lowercase()) {
                    "breakfast" -> MealType.MEAL_TYPE_BREAKFAST
                    "lunch" -> MealType.MEAL_TYPE_LUNCH
                    "dinner" -> MealType.MEAL_TYPE_DINNER
                    "snacks", "snack" -> MealType.MEAL_TYPE_SNACK
                    else -> MealType.MEAL_TYPE_UNKNOWN
                }
                val meta = if (!clientId.isNullOrBlank()) {
                    Metadata.manualEntry(clientRecordId = clientId)
                } else {
                    Metadata.manualEntry()
                }
                val record = NutritionRecord(
                    startTime = startTime,
                    startZoneOffset = offset,
                    endTime = endTime,
                    endZoneOffset = offset,
                    metadata = meta,
                    name = name,
                    mealType = mealType,
                    energy = Energy.kilocalories(calories.coerceAtLeast(0.0)),
                    protein = Mass.grams(protein.coerceAtLeast(0.0)),
                    totalCarbohydrate = Mass.grams(carbs.coerceAtLeast(0.0)),
                    totalFat = Mass.grams(fat.coerceAtLeast(0.0)),
                    dietaryFiber = if (fiber > 0.0) Mass.grams(fiber) else null,
                    sugar = if (sugar > 0.0) Mass.grams(sugar) else null,
                    sodium = if (sodiumMg > 0.0) Mass.milligrams(sodiumMg) else null
                )
                client.insertRecords(listOf(record))
                call.resolve(JSObject().put("written", true))
            } catch (e: Exception) {
                call.reject("Failed to write nutrition to Health Connect: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun writeHydration(call: PluginCall) {
        val amountMl = call.getDouble("amountMl") ?: 0.0
        val timeStr = call.getString("time")
        val clientId = call.getString("clientRecordId")
        if (amountMl <= 0.0) {
            call.reject("amountMl must be positive")
            return
        }
        scope.launch {
            try {
                val client = getClientOrNull()
                if (client == null) {
                    call.resolve(JSObject().put("written", false))
                    return@launch
                }
                val startTime = if (!timeStr.isNullOrBlank()) Instant.parse(timeStr) else Instant.now()
                val endTime = startTime.plusSeconds(60)
                val offset = ZoneId.systemDefault().rules.getOffset(startTime)
                val meta = if (!clientId.isNullOrBlank()) {
                    Metadata.manualEntry(clientRecordId = clientId)
                } else {
                    Metadata.manualEntry()
                }
                val record = HydrationRecord(
                    startTime = startTime,
                    startZoneOffset = offset,
                    endTime = endTime,
                    endZoneOffset = offset,
                    metadata = meta,
                    volume = Volume.milliliters(amountMl)
                )
                client.insertRecords(listOf(record))
                call.resolve(JSObject().put("written", true))
            } catch (e: Exception) {
                call.reject("Failed to write hydration to Health Connect: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun writeWeight(call: PluginCall) {
        val weightKg = call.getDouble("weightKg") ?: 0.0
        val timeStr = call.getString("time")
        val clientId = call.getString("clientRecordId")
        if (weightKg <= 0.0) {
            call.reject("weightKg must be positive")
            return
        }
        scope.launch {
            try {
                val client = getClientOrNull()
                if (client == null) {
                    call.resolve(JSObject().put("written", false))
                    return@launch
                }
                val time = if (!timeStr.isNullOrBlank()) Instant.parse(timeStr) else Instant.now()
                val offset = ZoneId.systemDefault().rules.getOffset(time)
                val meta = if (!clientId.isNullOrBlank()) {
                    Metadata.manualEntry(clientRecordId = clientId)
                } else {
                    Metadata.manualEntry()
                }
                val record = WeightRecord(
                    time = time,
                    zoneOffset = offset,
                    metadata = meta,
                    weight = Mass.kilograms(weightKg)
                )
                client.insertRecords(listOf(record))
                call.resolve(JSObject().put("written", true))
            } catch (e: Exception) {
                call.reject("Failed to write weight to Health Connect: ${e.message}", e)
            }
        }
    }

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }
}
