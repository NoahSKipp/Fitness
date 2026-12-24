package com.anvil.app

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Bundle
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Ongoing "workout in progress" notification: current exercise and set, plus a live rest-timer
 * countdown with -15s / Skip / +15s actions. On Android 16+ it requests promotion so the rest timer
 * shows as a chip in the status bar.
 */
object WorkoutNotifier {
    private const val PREFS = "anvil_workout_notif"
    private const val KEY_STATE = "state"
    private const val KEY_PENDING = "pending"
    const val CHANNEL_LIVE = "anvil_workout_live"
    const val CHANNEL_DONE = "anvil_rest_done"
    const val NOTIF_ID = 4201
    const val DONE_ID = 4202
    const val ACTION_ADD15 = "com.anvil.app.REST_ADD15"
    const val ACTION_SUB15 = "com.anvil.app.REST_SUB15"
    const val ACTION_SKIP = "com.anvil.app.REST_SKIP"
    const val ACTION_DONE = "com.anvil.app.REST_DONE"
    private const val ACCENT = 0xFFFF6A3D.toInt()

    data class State(
        val workoutTitle: String,
        val exercise: String,
        val detail: String,
        val restEndsAt: Long,
        val restTotalSeconds: Int,
        val imageUrl: String = "",
        val workoutStartedAt: Long = 0L,
    ) {
        fun toJson(): String = JSONObject()
            .put("workoutTitle", workoutTitle)
            .put("exercise", exercise)
            .put("detail", detail)
            .put("restEndsAt", restEndsAt)
            .put("restTotalSeconds", restTotalSeconds)
            .put("imageUrl", imageUrl)
            .put("workoutStartedAt", workoutStartedAt)
            .toString()

        companion object {
            fun fromJson(s: String): State? = try {
                val o = JSONObject(s)
                State(
                    o.optString("workoutTitle"),
                    o.optString("exercise"),
                    o.optString("detail"),
                    o.optLong("restEndsAt", 0L),
                    o.optInt("restTotalSeconds", 0),
                    o.optString("imageUrl"),
                    o.optLong("workoutStartedAt", 0L),
                )
            } catch (_: Exception) {
                null
            }
        }
    }

    @Volatile private var iconUrl: String = ""
    @Volatile private var iconBitmap: Bitmap? = null
    @Volatile private var iconLoading: String = ""

    /** Returns the cached exercise image, or starts a background download and re-posts when ready. */
    private fun exerciseIcon(ctx: Context, s: State): Bitmap? {
        val url = s.imageUrl
        if (url.isBlank()) return null
        if (url == iconUrl) return iconBitmap
        if (iconLoading != url) {
            iconLoading = url
            val app = ctx.applicationContext
            Thread {
                var bmp: Bitmap? = null
                try {
                    val c = URL(url).openConnection() as HttpURLConnection
                    c.connectTimeout = 5000
                    c.readTimeout = 5000
                    c.inputStream.use { raw ->
                        val full = BitmapFactory.decodeStream(raw)
                        if (full != null) {
                            val size = 192
                            val scale = size.toFloat() / maxOf(full.width, full.height)
                            bmp = if (scale < 1f) {
                                Bitmap.createScaledBitmap(full, (full.width * scale).toInt().coerceAtLeast(1), (full.height * scale).toInt().coerceAtLeast(1), true)
                            } else full
                        }
                    }
                } catch (_: Exception) {
                    bmp = null
                }
                iconLoading = ""
                if (bmp != null) {
                    iconUrl = url
                    iconBitmap = bmp
                    val current = loadState(app)
                    if (current != null && current.imageUrl == url) show(app, current)
                }
            }.start()
        }
        return null
    }

    fun loadState(ctx: Context): State? =
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_STATE, null)?.let { State.fromJson(it) }

    private fun saveState(ctx: Context, s: State?) {
        val e = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        if (s == null) e.remove(KEY_STATE) else e.putString(KEY_STATE, s.toJson())
        e.apply()
    }

    fun enqueueAction(ctx: Context, action: String) {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val arr = try { JSONArray(p.getString(KEY_PENDING, "[]")) } catch (_: Exception) { JSONArray() }
        arr.put(action)
        p.edit().putString(KEY_PENDING, arr.toString()).apply()
    }

    fun drainActions(ctx: Context): List<String> {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val arr = try { JSONArray(p.getString(KEY_PENDING, "[]")) } catch (_: Exception) { JSONArray() }
        p.edit().remove(KEY_PENDING).apply()
        return (0 until arr.length()).map { arr.getString(it) }
    }

    private fun ensureChannels(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val live = NotificationChannel(CHANNEL_LIVE, "Workout in progress", NotificationManager.IMPORTANCE_LOW)
        live.description = "Current set and rest timer while a workout is running"
        live.setShowBadge(false)
        nm.createNotificationChannel(live)
        val done = NotificationChannel(CHANNEL_DONE, "Rest timer finished", NotificationManager.IMPORTANCE_HIGH)
        done.description = "Alerts you when your rest is over"
        done.enableVibration(true)
        done.vibrationPattern = longArrayOf(0, 180, 90, 180)
        nm.createNotificationChannel(done)
    }

    private fun broadcast(ctx: Context, action: String, req: Int): PendingIntent {
        val i = Intent(ctx, WorkoutNotificationReceiver::class.java).setAction(action).setPackage(ctx.packageName)
        return PendingIntent.getBroadcast(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun openApp(ctx: Context): PendingIntent {
        val i = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
            ?: Intent(ctx, MainActivity::class.java)
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    fun show(ctx: Context, s: State) {
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return
        ensureChannels(ctx)
        saveState(ctx, s)

        val now = System.currentTimeMillis()
        val resting = s.restEndsAt > now
        val b = NotificationCompat.Builder(ctx, CHANNEL_LIVE)
            .setSmallIcon(R.drawable.ic_stat_anvil)
            .setColor(ACCENT)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setSubText(s.workoutTitle)
            .setContentIntent(openApp(ctx))

        exerciseIcon(ctx, s)?.let { b.setLargeIcon(it) }

        if (resting) {
            // Live countdown (also drives the Android 16 status-bar chip)
            b.setContentTitle("Rest · next up")
                .setContentText("${s.exercise} · ${s.detail}")
                .setStyle(NotificationCompat.BigTextStyle().bigText("${s.exercise}\n${s.detail}"))
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setWhen(s.restEndsAt)
                .setShowWhen(true)
                .addAction(0, "−15s", broadcast(ctx, ACTION_SUB15, 1))
                .addAction(0, "Skip", broadcast(ctx, ACTION_SKIP, 2))
                .addAction(0, "+15s", broadcast(ctx, ACTION_ADD15, 3))
            if (s.restTotalSeconds > 0) {
                val remaining = ((s.restEndsAt - now) / 1000).toInt().coerceIn(0, s.restTotalSeconds)
                b.setProgress(s.restTotalSeconds, s.restTotalSeconds - remaining, false)
            }
        } else {
            // Workout elapsed time ticks while no rest is running, so the chip is always live
            b.setContentTitle(s.exercise)
                .setContentText(s.detail)
                .setStyle(NotificationCompat.BigTextStyle().bigText(s.detail))
            if (s.workoutStartedAt > 0L) {
                b.setUsesChronometer(true)
                    .setWhen(s.workoutStartedAt)
                    .setShowWhen(true)
            } else {
                b.setShowWhen(false)
            }
        }

        if (Build.VERSION.SDK_INT >= 36) {
            // Android 16 "Live Updates": promote to a status-bar chip showing the rest countdown.
            val extras = Bundle()
            extras.putBoolean("android.requestPromotedOngoing", true)
            val secs = if (resting) ((s.restEndsAt - now) / 1000).coerceAtLeast(0) else ((now - s.workoutStartedAt) / 1000).coerceAtLeast(0)
            if (resting || s.workoutStartedAt > 0L) {
                extras.putString("android.shortCriticalText", "%d:%02d".format(secs / 60, secs % 60))
            }
            b.addExtras(extras)
        }

        try {
            NotificationManagerCompat.from(ctx).notify(NOTIF_ID, b.build())
        } catch (_: SecurityException) {
            return
        }
        scheduleRestDone(ctx, if (resting) s.restEndsAt else 0L)
    }

    private fun scheduleRestDone(ctx: Context, at: Long) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = broadcast(ctx, ACTION_DONE, 4)
        am.cancel(pi)
        if (at > System.currentTimeMillis()) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    /** Called by the alarm: refresh the ongoing card and ping the user. */
    fun restFinished(ctx: Context) {
        val s = loadState(ctx) ?: return
        if (s.restEndsAt == 0L || s.restEndsAt > System.currentTimeMillis() + 1500) return
        val cleared = s.copy(restEndsAt = 0L, restTotalSeconds = 0)
        show(ctx, cleared)
        ensureChannels(ctx)
        val n = NotificationCompat.Builder(ctx, CHANNEL_DONE)
            .setSmallIcon(R.drawable.ic_stat_anvil)
            .setColor(ACCENT)
            .setContentTitle("Rest over")
            .setContentText("Next: ${s.exercise} · ${s.detail}")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setTimeoutAfter(8000)
            .setVibrate(longArrayOf(0, 180, 90, 180))
            .setContentIntent(openApp(ctx))
            .build()
        try {
            NotificationManagerCompat.from(ctx).notify(DONE_ID, n)
        } catch (_: SecurityException) {
            // notifications not permitted
        }
    }

    /**
     * A set was completed on the watch. Rebuild the notification from the last state sent to the watch,
     * so the rest countdown and "next up" are right even when the app UI is not running.
     */
    fun onWatchSetCompleted(ctx: Context, exerciseIndex: Int, setIndex: Int) {
        try {
            val raw = ctx.getSharedPreferences("anvil_wear_last_state", Context.MODE_PRIVATE).getString("json", null) ?: return
            val p = JSONObject(raw)
            val exs = p.optJSONArray("exercises") ?: return
            val done = exs.optJSONObject(exerciseIndex)?.optJSONArray("sets")?.optJSONObject(setIndex) ?: return
            done.put("isCompleted", true)
            val restSeconds = exs.optJSONObject(exerciseIndex)?.optInt("restSeconds", 90) ?: 90
            val unit = p.optString("weightUnit", "kg")

            var nextName = ""
            var detail = ""
            outer@ for (i in 0 until exs.length()) {
                val ex = exs.optJSONObject(i) ?: continue
                val sets = ex.optJSONArray("sets") ?: continue
                for (j in 0 until sets.length()) {
                    val st = sets.optJSONObject(j) ?: continue
                    if (st.optBoolean("isCompleted", false)) continue
                    nextName = ex.optString("name", "Exercise")
                    val w = if (st.has("weightKg") && !st.isNull("weightKg")) st.optDouble("weightKg") else null
                    val r = if (st.has("reps") && !st.isNull("reps")) st.optInt("reps") else null
                    val start = ex.optDouble("startWeightKg", 0.0)
                    val added = w?.let { (it - start).coerceAtLeast(0.0) }
                    val shown = if (added == null) null else if (unit == "lb") Math.round(added * 2.20462 * 2) / 2.0 else Math.round(added * 100) / 100.0
                    val wText = shown?.let { (if (start > 0.0) "+" else "") + (if (it % 1.0 == 0.0) it.toLong().toString() else it.toString()) }
                    detail = "Set ${j + 1} of ${sets.length()}" + when {
                        wText != null && r != null -> " · $wText $unit × $r"
                        r != null -> " · $r reps"
                        else -> ""
                    }
                    break@outer
                }
            }
            val old = loadState(ctx)
            val started = try { java.time.Instant.parse(p.optString("startTime")).toEpochMilli() } catch (_: Exception) { old?.workoutStartedAt ?: 0L }
            ctx.getSharedPreferences("anvil_wear_last_state", Context.MODE_PRIVATE).edit().putString("json", p.toString()).apply()
            val now = System.currentTimeMillis()
            if (nextName.isEmpty()) {
                show(ctx, State(p.optString("title"), "All sets done", "Finish your workout when you're ready", 0L, 0, "", started))
            } else {
                val rest = restSeconds.coerceAtLeast(0)
                show(ctx, State(p.optString("title"), nextName, detail, if (rest > 0) now + rest * 1000L else 0L, rest, "", started))
            }
        } catch (_: Exception) {
            // best effort
        }
    }

    fun adjustRest(ctx: Context, deltaSeconds: Int, skip: Boolean) {
        val s = loadState(ctx) ?: return
        val now = System.currentTimeMillis()
        if (s.restEndsAt <= now) return
        val updated = if (skip) {
            s.copy(restEndsAt = 0L, restTotalSeconds = 0)
        } else {
            val ends = (s.restEndsAt + deltaSeconds * 1000L).coerceAtLeast(now + 1000)
            val remaining = ((ends - now) / 1000).toInt()
            s.copy(restEndsAt = ends, restTotalSeconds = maxOf(s.restTotalSeconds, remaining))
        }
        show(ctx, updated)
    }

    fun cancel(ctx: Context) {
        saveState(ctx, null)
        scheduleRestDone(ctx, 0L)
        try {
            NotificationManagerCompat.from(ctx).cancel(NOTIF_ID)
            NotificationManagerCompat.from(ctx).cancel(DONE_ID)
        } catch (_: SecurityException) {
            // ignore
        }
    }
}
