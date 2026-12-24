package com.anvil.wear

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.IBinder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class WorkoutHeartRateService : Service(), SensorEventListener {
    companion object {
        const val ACTION_START = "com.anvil.wear.ACTION_START_HR"
        const val ACTION_STOP = "com.anvil.wear.ACTION_STOP_HR"
        private const val CHANNEL_ID = "anvil_workout_hr"
        private const val NOTIF_ID = 4040

        fun start(context: Context) {
            val intent = Intent(context, WorkoutHeartRateService::class.java).apply {
                action = ACTION_START
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            val intent = Intent(context, WorkoutHeartRateService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var sensorManager: SensorManager? = null
    private var hrSensor: Sensor? = null
    private var lastEmitMs: Long = 0L
    private var lastBpm: Int = 0
    private var activeCalories: Double = 0.0

    override fun onCreate() {
        super.onCreate()
        createChannel()
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as? SensorManager
        hrSensor = sensorManager?.getDefaultSensor(Sensor.TYPE_HEART_RATE)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        startForeground(NOTIF_ID, buildNotification("Tracking workout heart rate"))
        // start() is called on every phone sync; only a new service instance (new workout) starts from zero.
        hrSensor?.let { sensor ->
            sensorManager?.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL)
        }
        return START_STICKY
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (event == null || event.sensor.type != Sensor.TYPE_HEART_RATE) return
        val bpm = event.values.firstOrNull()?.toInt() ?: return
        if (bpm < 35 || bpm > 235) return

        val now = System.currentTimeMillis()
        val deltaSec = if (lastEmitMs > 0L) ((now - lastEmitMs) / 1000.0).coerceIn(0.0, 30.0) else 0.0
        val shouldEmit = lastEmitMs == 0L || (now - lastEmitMs) >= 5000L || kotlin.math.abs(bpm - lastBpm) >= 6

        if (shouldEmit) {
            // Light active-calorie estimate based on HR elevation
            val kcalPerMin = ((bpm - 55).coerceAtLeast(10)) * 0.085
            if (deltaSec > 0.0) {
                activeCalories += kcalPerMin * (deltaSec / 60.0)
            }
            lastEmitMs = now
            lastBpm = bpm
            WearWorkoutRepository.updateLiveHeartRate(bpm, activeCalories)
            scope.launch {
                WearWorkoutRepository.sendHeartRate(applicationContext, bpm, activeCalories)
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
        // no-op
    }

    override fun onDestroy() {
        sensorManager?.unregisterListener(this)
        scope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Anvil Workout Heart Rate",
                NotificationManager.IMPORTANCE_LOW
            )
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(text: String): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("Anvil Workout")
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_stat_anvil)
            .setOngoing(true)
            .build()
    }
}
