package com.anvil.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class WorkoutNotificationReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            WorkoutNotifier.ACTION_ADD15 -> forward(context, "add15") { WorkoutNotifier.adjustRest(context, 15, false) }
            WorkoutNotifier.ACTION_SUB15 -> forward(context, "sub15") { WorkoutNotifier.adjustRest(context, -15, false) }
            WorkoutNotifier.ACTION_SKIP -> forward(context, "skip") { WorkoutNotifier.adjustRest(context, 0, true) }
            WorkoutNotifier.ACTION_DONE -> WorkoutNotifier.restFinished(context)
        }
    }

    private fun forward(context: Context, action: String, apply: () -> Unit) {
        apply()
        // Remember it for the web layer (applied when the WebView is running) and nudge it if alive.
        WorkoutNotifier.enqueueAction(context, action)
        WorkoutNotificationPlugin.activePlugin?.emitPending()
    }
}
