package com.anvil.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.net.HttpURLConnection
import java.net.URL
import java.time.Duration
import java.time.Instant
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/**
 * Asks the user's own server for new follows, likes and comments and posts them as phone
 * notifications. Android allows this every 15 minutes at most; it needs no push service.
 */
class SocialNotifyWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    override fun doWork(): Result {
        val ctx = applicationContext
        val snap = WidgetDataStore.load(ctx)
        if (!snap.hasCredentials || !NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return Result.success()
        val body = try {
            fetch("${snap.apiBaseUrl.trimEnd('/')}/api/v1/notifications?unread=true&limit=20", snap.authToken)
        } catch (_: Exception) {
            null
        } ?: return Result.success() // the next run tries again
        // Signed out while the request was running
        if (isStopped || WidgetDataStore.load(ctx).authToken != snap.authToken) return Result.success()
        SocialNotifier.showNew(ctx, body)
        return Result.success()
    }

    private fun fetch(url: String, token: String): JSONObject? {
        val conn = URL(url).openConnection() as HttpURLConnection
        return try {
            conn.connectTimeout = 10_000
            conn.readTimeout = 10_000
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("Accept", "application/json")
            if (conn.responseCode !in 200..299) null
            else JSONObject(conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() })
        } finally {
            conn.disconnect()
        }
    }

    companion object {
        private const val WORK_NAME = "anvil_social_notifications"

        fun schedule(ctx: Context) {
            val request = PeriodicWorkRequest.Builder(SocialNotifyWorker::class.java, 15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, request)
        }

        fun cancel(ctx: Context) {
            WorkManager.getInstance(ctx).cancelUniqueWork(WORK_NAME)
        }
    }
}

object SocialNotifier {
    private const val PREFS = "anvil_social_notif"
    private const val KEY_LAST = "last_created_at"
    private const val TAG = "anvil_social:"
    private const val NOTIF_ID = 4301
    private const val SUMMARY_ID = 4302
    private const val GROUP = "anvil_social"
    private const val CHANNEL_FOLLOWS = "anvil_social_follows"
    private const val CHANNEL_LIKES = "anvil_social_likes"
    private const val CHANNEL_COMMENTS = "anvil_social_comments"
    private const val CHANNEL_YEAR = "anvil_year_review"
    private const val CHANNEL_CHALLENGES = "anvil_challenges"

    fun showNew(ctx: Context, body: JSONObject) {
        val list = body.optJSONArray("notifications") ?: return
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        // Both are UTC timestamps in the same format, so they sort as text
        val tooOld = Instant.now().minus(Duration.ofDays(2)).toString()
        val after = maxOf(prefs.getString(KEY_LAST, "") ?: "", tooOld)
        val fresh = (0 until list.length())
            .mapNotNull { list.optJSONObject(it) }
            .filter { it.optString("created_at") > after }
            .sortedBy { it.optString("created_at") }
        if (fresh.isEmpty()) return

        createChannels(ctx)
        val manager = NotificationManagerCompat.from(ctx)
        try {
            for (n in fresh) {
                val (channel, title, text) = describe(n) ?: continue
                manager.notify(TAG + n.optString("id"), NOTIF_ID, builder(ctx, channel).setContentTitle(title).setContentText(text)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(text)).build())
            }
            // Bundles them once there are several; Android shows a lone one by itself
            manager.notify(TAG + "summary", SUMMARY_ID, builder(ctx, CHANNEL_FOLLOWS).setGroupSummary(true)
                .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN).build())
        } catch (_: SecurityException) {
            return // permission was taken away in the meantime
        }
        prefs.edit().putString(KEY_LAST, fresh.last().optString("created_at")).apply()
    }

    private fun describe(n: JSONObject): Triple<String, String, String>? {
        val name = n.optJSONObject("actor")?.optString("display_name").orEmpty().ifBlank { "Someone" }
        val post = n.optJSONObject("post")?.optString("title").orEmpty()
        val challenge = n.optJSONObject("challenge")?.optString("title").orEmpty()
        return when (n.optString("type")) {
            "like" -> Triple(CHANNEL_LIKES, "$name liked your workout", post)
            "comment" -> Triple(CHANNEL_COMMENTS, "$name commented on $post", if (n.isNull("comment")) "" else n.optString("comment"))
            "comment_like" -> Triple(CHANNEL_LIKES, "$name liked your comment", if (n.isNull("comment")) "" else n.optString("comment"))
            "comment_reply" -> Triple(CHANNEL_COMMENTS, "$name answered you on $post", if (n.isNull("comment")) "" else n.optString("comment"))
            "follow" -> Triple(CHANNEL_FOLLOWS, "$name follows you", "Tap to see who it is")
            "follow_request" -> Triple(CHANNEL_FOLLOWS, "$name wants to follow you", "Tap to approve or decline")
            "follow_accepted" -> Triple(CHANNEL_FOLLOWS, "$name accepted your request", "You now see their workouts in your feed")
            "challenge_invite" -> Triple(CHANNEL_CHALLENGES, "$name invites you to a challenge", challenge)
            "challenge_result" -> Triple(
                CHANNEL_CHALLENGES,
                if (n.optInt("place") == 1) "You won $challenge" else "$challenge is over",
                if (n.optInt("place") == 1) "First place. Tap to see the standings" else "You finished in place ${n.optInt("place")}",
            )
            "year_review" -> Triple(CHANNEL_YEAR, "Your ${n.optInt("year")} in iron is ready", "Tap to look back on your year")
            else -> null
        }
    }

    private fun builder(ctx: Context, channel: String): NotificationCompat.Builder {
        val tap = WidgetDataStore.buildActionPendingIntent(ctx, WidgetDataStore.ACTION_OPEN_NOTIFICATIONS, NOTIF_ID)
        return NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_stat_anvil)
            .setColor(0xFFFF6A3D.toInt())
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_SOCIAL)
            .setGroup(GROUP)
    }

    private fun createChannels(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = ctx.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL_FOLLOWS, "Followers", NotificationManager.IMPORTANCE_DEFAULT))
        manager.createNotificationChannel(NotificationChannel(CHANNEL_LIKES, "Likes", NotificationManager.IMPORTANCE_DEFAULT))
        manager.createNotificationChannel(NotificationChannel(CHANNEL_COMMENTS, "Comments", NotificationManager.IMPORTANCE_DEFAULT))
        manager.createNotificationChannel(NotificationChannel(CHANNEL_CHALLENGES, "Challenges", NotificationManager.IMPORTANCE_DEFAULT))
        manager.createNotificationChannel(NotificationChannel(CHANNEL_YEAR, "Year in review", NotificationManager.IMPORTANCE_DEFAULT))
    }

    /** Removes what is still in the notification shade, once it was read in the app. */
    fun clearShown(ctx: Context) {
        val manager = ctx.getSystemService(NotificationManager::class.java)
        for (n in manager.activeNotifications) {
            if (n.tag?.startsWith(TAG) == true) manager.cancel(n.tag, n.id)
        }
    }

    fun forget(ctx: Context) {
        clearShown(ctx)
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    }
}
