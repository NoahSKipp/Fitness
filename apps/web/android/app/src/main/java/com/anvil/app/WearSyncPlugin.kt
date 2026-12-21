package com.anvil.app

import android.net.Uri
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import java.nio.charset.StandardCharsets
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import org.json.JSONObject

@CapacitorPlugin(name = "WearSync")
class WearSyncPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun load() {
        super.load()
        WearSessionBuffer.activePlugin = this
    }

    override fun handleOnDestroy() {
        if (WearSessionBuffer.activePlugin === this) {
            WearSessionBuffer.activePlugin = null
        }
        scope.cancel()
        super.handleOnDestroy()
    }

    fun emitSetCompleted(obj: JSObject) {
        notifyListeners("wearSetCompleted", obj)
    }

    fun emitRestAction(obj: JSObject) {
        notifyListeners("wearRestAction", obj)
    }

    fun emitHeartRate(obj: JSObject) {
        notifyListeners("wearHeartRate", obj)
    }

    @PluginMethod
    fun getConnectedNodes(call: PluginCall) {
        scope.launch {
            try {
                val nodes = Wearable.getNodeClient(context).connectedNodes.await()
                val capableNodeIds = try {
                    Wearable.getCapabilityClient(context)
                        .getCapability("anvil_wear_companion", CapabilityClient.FILTER_ALL)
                        .await()
                        .nodes
                        .map { it.id }
                        .toSet()
                } catch (_: Exception) {
                    emptySet()
                }
                val arr = JSArray()
                for (n in nodes) {
                    val obj = JSObject()
                    obj.put("id", n.id)
                    obj.put("displayName", n.displayName)
                    obj.put("isNearby", n.isNearby)
                    obj.put("hasAnvilApp", capableNodeIds.contains(n.id))
                    arr.put(obj)
                }
                val ret = JSObject()
                ret.put("nodes", arr)
                call.resolve(ret)
            } catch (_: Exception) {
                val ret = JSObject()
                ret.put("nodes", JSArray())
                call.resolve(ret)
            }
        }
    }

    @PluginMethod
    fun pushActiveWorkout(call: PluginCall) {
        val json = call.getString("json") ?: ""
        if (json.isBlank()) {
            val ret = JSObject()
            ret.put("ok", false)
            ret.put("nodeCount", 0)
            call.resolve(ret)
            return
        }

        scope.launch {
            try {
                val bytes = json.toByteArray(StandardCharsets.UTF_8)
                val putReq = PutDataMapRequest.create("/anvil/workout/state").apply {
                    dataMap.putString("payload", json)
                    dataMap.putLong("updatedAt", System.currentTimeMillis())
                }.asPutDataRequest().setUrgent()

                try {
                    Wearable.getDataClient(context).putDataItem(putReq).await()
                } catch (_: Exception) {
                    // non-fatal if DataClient unavailable
                }

                val nodes = Wearable.getNodeClient(context).connectedNodes.await()
                var sent = 0
                for (node in nodes) {
                    try {
                        Wearable.getMessageClient(context)
                            .sendMessage(node.id, "/anvil/workout/state", bytes)
                            .await()
                        sent++
                    } catch (_: Exception) {
                        // continue to other nodes
                    }
                }
                val ret = JSObject()
                ret.put("ok", true)
                ret.put("nodeCount", sent)
                call.resolve(ret)
            } catch (_: Exception) {
                val ret = JSObject()
                ret.put("ok", false)
                ret.put("nodeCount", 0)
                call.resolve(ret)
            }
        }
    }

    @PluginMethod
    fun notifyWorkoutFinished(call: PluginCall) {
        val workoutId = call.getString("workoutId") ?: ""
        scope.launch {
            try {
                val payload = JSONObject().put("workoutId", workoutId).toString()
                    .toByteArray(StandardCharsets.UTF_8)
                val nodes = Wearable.getNodeClient(context).connectedNodes.await()
                for (node in nodes) {
                    try {
                        Wearable.getMessageClient(context)
                            .sendMessage(node.id, "/anvil/workout/finish", payload)
                            .await()
                    } catch (_: Exception) {
                        // ignore
                    }
                }
                try {
                    Wearable.getDataClient(context)
                        .deleteDataItems(Uri.parse("wear://*/anvil/workout/state"))
                        .await()
                } catch (_: Exception) {
                    // ignore
                }
            } catch (_: Exception) {
                // ignore on devices without Wear OS
            }
            val ret = JSObject()
            ret.put("ok", true)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun getLatestHeartRate(call: PluginCall) {
        call.resolve(WearSessionBuffer.snapshot())
    }

    @PluginMethod
    fun clearHeartRateSession(call: PluginCall) {
        WearSessionBuffer.clear()
        val ret = JSObject()
        ret.put("ok", true)
        call.resolve(ret)
    }
}
