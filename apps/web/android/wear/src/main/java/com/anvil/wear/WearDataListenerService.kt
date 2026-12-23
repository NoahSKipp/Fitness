package com.anvil.wear

import android.Manifest
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import java.nio.charset.StandardCharsets

class WearDataListenerService : WearableListenerService() {
    override fun onDataChanged(dataEvents: DataEventBuffer) {
        for (event in dataEvents) {
            val path = event.dataItem.uri.path
            if (event.type == DataEvent.TYPE_CHANGED && path == "/anvil/workout/state") {
                val payload = DataMapItem.fromDataItem(event.dataItem).dataMap.getString("payload") ?: continue
                handleStatePayload(payload)
            } else if (event.type == DataEvent.TYPE_CHANGED && path == "/anvil/routines/catalog") {
                val payload = DataMapItem.fromDataItem(event.dataItem).dataMap.getString("payload") ?: continue
                WearWorkoutRepository.parseRoutinesCatalogJson(applicationContext, payload)
            } else if (event.type == DataEvent.TYPE_DELETED && path == "/anvil/workout/state") {
                handleWorkoutFinished()
            }
        }
    }

    override fun onMessageReceived(messageEvent: MessageEvent) {
        val raw = try {
            String(messageEvent.data, StandardCharsets.UTF_8)
        } catch (_: Exception) {
            return
        }
        when (messageEvent.path) {
            "/anvil/workout/state" -> handleStatePayload(raw)
            "/anvil/workout/finish" -> handleWorkoutFinished()
            "/anvil/routines/catalog" -> WearWorkoutRepository.parseRoutinesCatalogJson(applicationContext, raw)
        }
    }

    private fun handleStatePayload(json: String) {
        WearWorkoutRepository.parseStateJson(json)
        WearWorkoutLauncher.onStateReceived(applicationContext, json)
        RestAlert.schedule(applicationContext, WearWorkoutRepository.workout.value?.restTimerEndsAt)
        val hasSensorPerm = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.BODY_SENSORS
        ) == PackageManager.PERMISSION_GRANTED
        if (hasSensorPerm) {
            try {
                WorkoutHeartRateService.start(this)
            } catch (_: Exception) {
                // ignore if background FGS blocked by OS
            }
        }
    }

    private fun handleWorkoutFinished() {
        WearWorkoutRepository.clearWorkout()
        RestAlert.cancel()
        WearWorkoutLauncher.onWorkoutFinished(applicationContext)
        try {
            WorkoutHeartRateService.stop(this)
        } catch (_: Exception) {
            // ignore
        }
    }
}
