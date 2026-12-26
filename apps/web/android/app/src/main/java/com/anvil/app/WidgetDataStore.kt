package com.anvil.app

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

data class WidgetSnapshot(
    val apiBaseUrl: String,
    val authToken: String,
    val weightUnit: String,
    val waterUnit: String,
    val calYear: Int,
    val calMonth: Int,
    val calWorkoutDays: Set<Int>,
    val calWorkoutCount: Int,
    val calDurationSeconds: Int,
    val calVolumeKg: Double,
    val streakDays: Int,
    val nutDate: String,
    val nutDayType: String,
    val nutCalories: Double,
    val nutCaloriesTarget: Double,
    val nutProtein: Double,
    val nutProteinTarget: Double,
    val nutCarbs: Double,
    val nutCarbsTarget: Double,
    val nutFat: Double,
    val nutFatTarget: Double,
    val nutWaterMl: Double,
    val nutWaterTargetMl: Double,
    val lastUpdatedMs: Long
) {
    val hasCredentials: Boolean
        get() = apiBaseUrl.isNotBlank() && authToken.isNotBlank()
}

object WidgetDataStore {
    private const val PREFS_NAME = "anvil_widget_prefs"
    private const val STALE_AFTER_MS = 5 * 60 * 1000L

    private const val KEY_API_BASE_URL = "api_base_url"
    private const val KEY_AUTH_TOKEN = "auth_token"
    private const val KEY_WEIGHT_UNIT = "weight_unit"
    private const val KEY_WATER_UNIT = "water_unit"

    private const val KEY_CAL_YEAR = "cal_year"
    private const val KEY_CAL_MONTH = "cal_month"
    private const val KEY_CAL_WORKOUT_DAYS = "cal_workout_days"
    private const val KEY_CAL_WORKOUT_COUNT = "cal_workout_count"
    private const val KEY_CAL_DURATION_SEC = "cal_duration_sec"
    private const val KEY_CAL_VOLUME_KG = "cal_volume_kg"
    private const val KEY_STREAK_DAYS = "streak_days"

    private const val KEY_NUT_DATE = "nut_date"
    private const val KEY_NUT_DAY_TYPE = "nut_day_type"
    private const val KEY_NUT_CALORIES = "nut_calories"
    private const val KEY_NUT_CALORIES_TARGET = "nut_calories_target"
    private const val KEY_NUT_PROTEIN = "nut_protein"
    private const val KEY_NUT_PROTEIN_TARGET = "nut_protein_target"
    private const val KEY_NUT_CARBS = "nut_carbs"
    private const val KEY_NUT_CARBS_TARGET = "nut_carbs_target"
    private const val KEY_NUT_FAT = "nut_fat"
    private const val KEY_NUT_FAT_TARGET = "nut_fat_target"
    private const val KEY_NUT_WATER_ML = "nut_water_ml"
    private const val KEY_NUT_WATER_TARGET_ML = "nut_water_target_ml"

    private const val KEY_LAST_UPDATED_MS = "last_updated_ms"

    const val ACTION_EXTRA = "anvil_widget_action"
    const val ACTION_OPEN_WORKOUT = "open_workout"
    const val ACTION_OPEN_NUTRITION = "open_nutrition"
    const val ACTION_START_WORKOUT = "start_workout"
    const val ACTION_QUICK_FOOD = "quick_food"
    const val ACTION_OPEN_NOTIFICATIONS = "open_notifications"

    fun load(context: Context): WidgetSnapshot {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val today = LocalDate.now()
        val daysRaw = prefs.getString(KEY_CAL_WORKOUT_DAYS, "") ?: ""
        val workoutDays = daysRaw.split(",")
            .mapNotNull { it.trim().toIntOrNull() }
            .filter { it in 1..31 }
            .toSet()

        return WidgetSnapshot(
            apiBaseUrl = prefs.getString(KEY_API_BASE_URL, "") ?: "",
            authToken = prefs.getString(KEY_AUTH_TOKEN, "") ?: "",
            weightUnit = prefs.getString(KEY_WEIGHT_UNIT, "kg") ?: "kg",
            waterUnit = prefs.getString(KEY_WATER_UNIT, "ml") ?: "ml",
            calYear = prefs.getInt(KEY_CAL_YEAR, today.year),
            calMonth = prefs.getInt(KEY_CAL_MONTH, today.monthValue),
            calWorkoutDays = workoutDays,
            calWorkoutCount = prefs.getInt(KEY_CAL_WORKOUT_COUNT, 0),
            calDurationSeconds = prefs.getInt(KEY_CAL_DURATION_SEC, 0),
            calVolumeKg = prefs.getFloat(KEY_CAL_VOLUME_KG, 0f).toDouble(),
            streakDays = prefs.getInt(KEY_STREAK_DAYS, 0),
            nutDate = prefs.getString(KEY_NUT_DATE, today.toString()) ?: today.toString(),
            nutDayType = prefs.getString(KEY_NUT_DAY_TYPE, "training") ?: "training",
            nutCalories = prefs.getFloat(KEY_NUT_CALORIES, 0f).toDouble(),
            nutCaloriesTarget = prefs.getFloat(KEY_NUT_CALORIES_TARGET, 2000f).toDouble(),
            nutProtein = prefs.getFloat(KEY_NUT_PROTEIN, 0f).toDouble(),
            nutProteinTarget = prefs.getFloat(KEY_NUT_PROTEIN_TARGET, 150f).toDouble(),
            nutCarbs = prefs.getFloat(KEY_NUT_CARBS, 0f).toDouble(),
            nutCarbsTarget = prefs.getFloat(KEY_NUT_CARBS_TARGET, 200f).toDouble(),
            nutFat = prefs.getFloat(KEY_NUT_FAT, 0f).toDouble(),
            nutFatTarget = prefs.getFloat(KEY_NUT_FAT_TARGET, 70f).toDouble(),
            nutWaterMl = prefs.getFloat(KEY_NUT_WATER_ML, 0f).toDouble(),
            nutWaterTargetMl = prefs.getFloat(KEY_NUT_WATER_TARGET_ML, 2500f).toDouble(),
            lastUpdatedMs = prefs.getLong(KEY_LAST_UPDATED_MS, 0L)
        )
    }

    fun isStale(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val last = prefs.getLong(KEY_LAST_UPDATED_MS, 0L)
        return System.currentTimeMillis() - last > STALE_AFTER_MS
    }

    fun saveFromJson(context: Context, data: JSONObject) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val today = LocalDate.now()
        val editor = prefs.edit()

        if (data.has("apiBaseUrl") && !data.isNull("apiBaseUrl")) {
            editor.putString(KEY_API_BASE_URL, data.optString("apiBaseUrl", "").trimEnd('/'))
        }
        if (data.has("authToken") && !data.isNull("authToken")) {
            editor.putString(KEY_AUTH_TOKEN, data.optString("authToken", ""))
        }
        if (data.has("weightUnit") && !data.isNull("weightUnit")) {
            editor.putString(KEY_WEIGHT_UNIT, if (data.optString("weightUnit") == "lb") "lb" else "kg")
        }
        if (data.has("waterUnit") && !data.isNull("waterUnit")) {
            editor.putString(KEY_WATER_UNIT, if (data.optString("waterUnit") == "oz") "oz" else "ml")
        }

        val cal = data.optJSONObject("calendar")
        if (cal != null) {
            editor.putInt(KEY_CAL_YEAR, cal.optInt("year", today.year))
            editor.putInt(KEY_CAL_MONTH, cal.optInt("month", today.monthValue))
            val arr = cal.optJSONArray("workoutDays") ?: JSONArray()
            val days = mutableListOf<Int>()
            for (i in 0 until arr.length()) {
                val d = arr.optInt(i, -1)
                if (d in 1..31) days.add(d)
            }
            editor.putString(KEY_CAL_WORKOUT_DAYS, days.distinct().sorted().joinToString(","))
            editor.putInt(KEY_CAL_WORKOUT_COUNT, cal.optInt("workoutCount", 0))
            editor.putInt(KEY_CAL_DURATION_SEC, cal.optInt("totalDurationSeconds", 0))
            editor.putFloat(KEY_CAL_VOLUME_KG, cal.optDouble("totalVolumeKg", 0.0).toFloat())
            editor.putInt(KEY_STREAK_DAYS, cal.optInt("streakDays", 0))
        }

        val nut = data.optJSONObject("nutrition")
        if (nut != null) {
            editor.putString(KEY_NUT_DATE, nut.optString("date", today.toString()))
            editor.putString(KEY_NUT_DAY_TYPE, nut.optString("dayType", "training"))
            editor.putFloat(KEY_NUT_CALORIES, nut.optDouble("calories", 0.0).toFloat())
            editor.putFloat(KEY_NUT_CALORIES_TARGET, nut.optDouble("caloriesTarget", 2000.0).toFloat())
            editor.putFloat(KEY_NUT_PROTEIN, nut.optDouble("protein", 0.0).toFloat())
            editor.putFloat(KEY_NUT_PROTEIN_TARGET, nut.optDouble("proteinTarget", 150.0).toFloat())
            editor.putFloat(KEY_NUT_CARBS, nut.optDouble("carbs", 0.0).toFloat())
            editor.putFloat(KEY_NUT_CARBS_TARGET, nut.optDouble("carbsTarget", 200.0).toFloat())
            editor.putFloat(KEY_NUT_FAT, nut.optDouble("fat", 0.0).toFloat())
            editor.putFloat(KEY_NUT_FAT_TARGET, nut.optDouble("fatTarget", 70.0).toFloat())
            editor.putFloat(KEY_NUT_WATER_ML, nut.optDouble("waterMl", 0.0).toFloat())
            editor.putFloat(KEY_NUT_WATER_TARGET_ML, nut.optDouble("waterTargetMl", 2500.0).toFloat())
        }

        editor.putLong(KEY_LAST_UPDATED_MS, System.currentTimeMillis())
        editor.apply()
    }

    fun clear(context: Context) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply()
        updateAllWidgets(context)
    }

    fun updateAllWidgets(context: Context) {
        WorkoutCalendarWidgetProvider.updateAll(context)
        NutritionWidgetProvider.updateAll(context)
        QuickActionsWidgetProvider.updateAll(context)
    }

    fun refreshFromServerBlocking(context: Context): Boolean {
        val current = load(context)
        if (!current.hasCredentials) return false

        val base = current.apiBaseUrl.trimEnd('/')
        val token = current.authToken
        val today = LocalDate.now()
        val firstOfMonth = today.withDayOfMonth(1)
        val lastOfMonth = today.withDayOfMonth(today.lengthOfMonth())
        val zone = ZoneId.systemDefault()

        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val editor = prefs.edit()
        var updatedAny = false

        // 1. Monthly workouts
        try {
            val fromStr = firstOfMonth.minusDays(1).toString()
            val toStr = lastOfMonth.plusDays(1).toString()
            val body = httpGetJson("$base/api/v1/workouts?from=$fromStr&to=$toStr&status=completed&limit=100", token)
            if (body != null) {
                val arr = body.optJSONArray("workouts") ?: JSONArray()
                val days = mutableSetOf<Int>()
                var count = 0
                var totalSec = 0
                var totalVolKg = 0.0
                for (i in 0 until arr.length()) {
                    val w = arr.optJSONObject(i) ?: continue
                    val startIso = w.optString("start_time", "")
                    if (startIso.isBlank()) continue
                    // Where the workout took place, if the server knows
                    val workoutZone = try {
                        ZoneId.of(w.optString("time_zone", ""))
                    } catch (_: Exception) {
                        zone
                    }
                    val localDate = try {
                        Instant.parse(startIso).atZone(workoutZone).toLocalDate()
                    } catch (_: Exception) {
                        continue
                    }
                    if (localDate.year == today.year && localDate.monthValue == today.monthValue) {
                        days.add(localDate.dayOfMonth)
                        count++
                        totalSec += w.optInt("duration_seconds", 0)
                        totalVolKg += w.optDouble("total_volume_kg", 0.0)
                    }
                }
                editor.putInt(KEY_CAL_YEAR, today.year)
                editor.putInt(KEY_CAL_MONTH, today.monthValue)
                editor.putString(KEY_CAL_WORKOUT_DAYS, days.sorted().joinToString(","))
                editor.putInt(KEY_CAL_WORKOUT_COUNT, count)
                editor.putInt(KEY_CAL_DURATION_SEC, totalSec)
                editor.putFloat(KEY_CAL_VOLUME_KG, totalVolKg.toFloat())
                updatedAny = true
            }
        } catch (_: Exception) {
            // keep cached calendar values
        }

        // 2. Streak summary
        try {
            val analytics = httpGetJson("$base/api/v1/workouts/analytics/summary?days=30", token)
            if (analytics != null && analytics.has("current_streak_days")) {
                editor.putInt(KEY_STREAK_DAYS, analytics.optInt("current_streak_days", 0))
                updatedAny = true
            }
        } catch (_: Exception) {
            // ignore
        }

        // 3. Today's nutrition
        try {
            val todayStr = today.toString()
            val nutRes = httpGetJson("$base/api/v1/nutrition/logs?from=$todayStr&to=$todayStr", token)
            val daysArr = nutRes?.optJSONArray("days")
            val dayObj = if (daysArr != null && daysArr.length() > 0) daysArr.optJSONObject(0) else null
            if (dayObj != null) {
                val totals = dayObj.optJSONObject("totals")
                val target = dayObj.optJSONObject("target")
                editor.putString(KEY_NUT_DATE, todayStr)
                editor.putString(KEY_NUT_DAY_TYPE, dayObj.optString("day_type", "training"))
                if (totals != null) {
                    editor.putFloat(KEY_NUT_CALORIES, totals.optDouble("calories_kcal", totals.optDouble("calories", 0.0)).toFloat())
                    editor.putFloat(KEY_NUT_PROTEIN, totals.optDouble("protein_g", 0.0).toFloat())
                    editor.putFloat(KEY_NUT_CARBS, totals.optDouble("carbs_g", 0.0).toFloat())
                    editor.putFloat(KEY_NUT_FAT, totals.optDouble("fat_g", 0.0).toFloat())
                    editor.putFloat(KEY_NUT_WATER_ML, totals.optDouble("water_ml", dayObj.optDouble("water_ml", 0.0)).toFloat())
                } else {
                    editor.putFloat(KEY_NUT_WATER_ML, dayObj.optDouble("water_ml", 0.0).toFloat())
                }
                if (target != null) {
                    editor.putFloat(KEY_NUT_CALORIES_TARGET, target.optDouble("calories_kcal", target.optDouble("calories", 2000.0)).toFloat())
                    editor.putFloat(KEY_NUT_PROTEIN_TARGET, target.optDouble("protein_g", 150.0).toFloat())
                    editor.putFloat(KEY_NUT_CARBS_TARGET, target.optDouble("carbs_g", 200.0).toFloat())
                    editor.putFloat(KEY_NUT_FAT_TARGET, target.optDouble("fat_g", 70.0).toFloat())
                    editor.putFloat(KEY_NUT_WATER_TARGET_ML, target.optDouble("water_ml", 2500.0).toFloat())
                }
                updatedAny = true
            }
        } catch (_: Exception) {
            // keep cached nutrition values
        }

        if (updatedAny) {
            editor.putLong(KEY_LAST_UPDATED_MS, System.currentTimeMillis())
            editor.apply()
            updateAllWidgets(context)
        }
        return updatedAny
    }

    private fun httpGetJson(urlStr: String, bearerToken: String): JSONObject? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 6000
                readTimeout = 8000
                setRequestProperty("Authorization", "Bearer $bearerToken")
                setRequestProperty("Accept", "application/json")
            }
            if (conn.responseCode in 200..299) {
                val text = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { it.readText() }
                JSONObject(text)
            } else {
                null
            }
        } finally {
            conn?.disconnect()
        }
    }

    fun getLocale(context: Context): Locale {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                context.resources.configuration.locales[0] ?: Locale.getDefault()
            } else {
                @Suppress("DEPRECATION")
                context.resources.configuration.locale ?: Locale.getDefault()
            }
        } catch (_: Exception) {
            Locale.getDefault()
        }
    }

    fun isGerman(locale: Locale): Boolean = locale.language.lowercase(Locale.ROOT) == "de"

    fun formatDurationLocalized(totalSeconds: Int, locale: Locale): String {
        val minsTotal = maxOf(0, totalSeconds / 60)
        val hrs = minsTotal / 60
        val mins = minsTotal % 60
        return if (isGerman(locale)) {
            if (hrs > 0) "$hrs Std. $mins Min." else "$mins Min."
        } else {
            if (hrs > 0) "${hrs}h ${mins}m" else "${mins}m"
        }
    }

    fun formatVolumeLocalized(volumeKg: Double, weightUnit: String, locale: Locale): String {
        val isLb = weightUnit == "lb"
        val value = if (isLb) volumeKg * 2.20462262 else volumeKg
        val unitLabel = if (isLb) "lb" else "kg"
        return if (value >= 1000.0) {
            val df = DecimalFormat("0.0", DecimalFormatSymbols(locale))
            "${df.format(value / 1000.0)}k $unitLabel"
        } else {
            val nf = NumberFormat.getIntegerInstance(locale)
            "${nf.format(Math.round(value))} $unitLabel"
        }
    }

    fun formatWaterLocalized(waterMl: Double, targetMl: Double, waterUnit: String, locale: Locale): String {
        val label = if (isGerman(locale)) "Wasser" else "Water"
        return if (waterUnit == "oz") {
            val cur = Math.round(waterMl / 29.5735)
            val tgt = Math.round(targetMl / 29.5735)
            "$label: $cur / $tgt oz"
        } else {
            val df = DecimalFormat("0.0", DecimalFormatSymbols(locale))
            "$label: ${df.format(waterMl / 1000.0)} / ${df.format(targetMl / 1000.0)} L"
        }
    }

    fun formatShortTime(epochMs: Long): String {
        if (epochMs <= 0L) return "Tap to sync"
        val time: LocalTime = Instant.ofEpochMilli(epochMs).atZone(ZoneId.systemDefault()).toLocalTime()
        return time.format(DateTimeFormatter.ofPattern("HH:mm"))
    }

    fun buildActionPendingIntent(context: Context, action: String, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(ACTION_EXTRA, action)
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getActivity(context, requestCode, intent, flags)
    }
}
