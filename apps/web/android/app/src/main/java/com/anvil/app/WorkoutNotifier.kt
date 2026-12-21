package com.anvil.app

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject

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
    private const val ACCENT = 0xFF9D8CF6.toInt()

    data class State(
        val workoutTitle: String,
        val exercise: String,
        val detail: String,
        val restEndsAt: Long,
        val restTotalSeconds: Int,
    ) {
        fun toJson(): String = JSONObject()
            .put("workoutTitle", workoutTitle)
            .put("exercise", exercise)
            .put("detail", detail)
            .put("restEndsAt", restEndsAt)
            .put("restTotalSeconds", restTotalSeconds)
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
                )
            } catch (_: Exception) {
                null
            }
        }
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

        if (resting) {
            b.setContentTitle("Rest")
                .setContentText(s.detail)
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
            b.setContentTitle(s.exercise)
                .setContentText(s.detail)
                .setShowWhen(false)
        }

        if (Build.VERSION.SDK_INT >= 36) {
            // Android 16 "Live Updates": promote to a status-bar chip showing the rest countdown.
            val extras = Bundle()
            extras.putBoolean("android.requestPromotedOngoing", true)
            if (resting) {
                val secs = ((s.restEndsAt - now) / 1000).coerceAtLeast(0)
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
            .setContentText("${s.exercise} · ${s.detail}")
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
