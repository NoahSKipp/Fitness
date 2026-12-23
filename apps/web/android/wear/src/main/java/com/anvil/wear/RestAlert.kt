package com.anvil.wear

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/**
 * Buzzes the wrist when a rest timer runs out. Scheduled from the process (not a screen), so it still
 * fires if the watch app is not the thing on screen, as long as the workout service keeps us alive.
 */
object RestAlert {
    private val handler = Handler(Looper.getMainLooper())
    private var pending: Runnable? = null
    private var scheduledFor: Long = -1L

    fun schedule(context: Context, endsAtMs: Long?) {
        val app = context.applicationContext
        if (endsAtMs == null) {
            cancel()
            return
        }
        if (endsAtMs == scheduledFor) return
        cancel()
        val delay = endsAtMs - System.currentTimeMillis()
        if (delay <= 0L) return
        scheduledFor = endsAtMs
        val r = Runnable {
            scheduledFor = -1L
            pending = null
            buzz(app)
        }
        pending = r
        handler.postDelayed(r, delay)
    }

    fun cancel() {
        pending?.let { handler.removeCallbacks(it) }
        pending = null
        scheduledFor = -1L
    }

    private fun buzz(context: Context) {
        try {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
            // two short pulses and a long one: clearly "rest is over"
            vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 220, 140, 220, 140, 500), -1))
        } catch (_: Exception) {
            // no vibrator
        }
    }
}
