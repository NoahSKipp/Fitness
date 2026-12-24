package com.anvil.wear

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject

/**
 * When the phone starts a workout, bring the watch companion up automatically.
 * Background activity starts are restricted, so this posts a full-screen-intent notification
 * (opens the app straight away when the screen is on) plus an ongoing card for the workout's duration.
 */
object WearWorkoutLauncher {
    private const val PREFS = "anvil_wear_launch"
    private const val KEY_LAST = "last_workout_id"
    private const val CHANNEL = "anvil_workout_started"
    private const val ID_ONGOING = 7101

    fun onStateReceived(context: Context, json: String) {
        val id = try { JSONObject(json).optString("workoutId") } catch (_: Exception) { "" }
        if (id.isBlank()) return
        val title = try { JSONObject(json).optString("title") } catch (_: Exception) { "" }
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val isNew = prefs.getString(KEY_LAST, null) != id
        if (isNew) prefs.edit().putString(KEY_LAST, id).apply()
        post(context, title.ifBlank { "Workout" }, fullScreen = isNew)
    }

    fun onWorkoutFinished(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_LAST).apply()
        try {
            NotificationManagerCompat.from(context).cancel(ID_ONGOING)
        } catch (_: SecurityException) {
            // ignore
        }
    }

    private fun post(context: Context, title: String, fullScreen: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, "Workout in progress", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        val intent = Intent(context, WearMainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pi = PendingIntent.getActivity(
            context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val b = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_anvil)
            .setContentTitle(title)
            .setContentText("Workout running · tap to open")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setContentIntent(pi)
        if (fullScreen) b.setFullScreenIntent(pi, true)
        try {
            NotificationManagerCompat.from(context).notify(ID_ONGOING, b.build())
        } catch (_: SecurityException) {
            // notification permission not granted on the watch
        }
    }
}
