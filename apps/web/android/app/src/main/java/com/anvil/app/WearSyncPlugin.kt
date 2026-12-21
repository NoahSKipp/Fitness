package com.anvil.app

import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.Wearable
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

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

    fun emitRequestSync() {
        notifyListeners("wearRequestSync", JSObject())
    }

    fun emitStartWorkout(obj: JSObject) {
        notifyListeners("wearStartWorkout", obj)
    }

    fun emitFinishWorkout(obj: JSObject) {
        notifyListeners("wearFinishWorkout", obj)
    }

    fun emitDiscardWorkout(obj: JSObject) {
        notifyListeners("wearDiscardWorkout", obj)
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
    fun pushRoutinesCatalog(call: PluginCall) {
        val json = call.getString("json") ?: ""
        if (json.isBlank()) {
            call.resolve(JSObject().put("ok", false).put("nodeCount", 0))
            return
        }
        scope.launch {
            val sent = WearBackgroundBridge.pushRoutinesCatalog(context, json)
            call.resolve(JSObject().put("ok", true).put("nodeCount", sent))
        }
    }

    @PluginMethod
    fun pushActiveWorkout(call: PluginCall) {
        val json = call.getString("json") ?: ""
        if (json.isBlank()) {
            call.resolve(JSObject().put("ok", false).put("nodeCount", 0))
            return
        }
        scope.launch {
            val sent = WearBackgroundBridge.pushWorkoutState(context, json)
            call.resolve(JSObject().put("ok", true).put("nodeCount", sent))
        }
    }

    @PluginMethod
    fun notifyWorkoutFinished(call: PluginCall) {
        val workoutId = call.getString("workoutId") ?: ""
        scope.launch {
            WearBackgroundBridge.pushWorkoutFinished(context, workoutId)
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun getLatestHeartRate(call: PluginCall) {
        call.resolve(WearSessionBuffer.snapshot())
    }

    @PluginMethod
    fun clearHeartRateSession(call: PluginCall) {
        WearSessionBuffer.clear()
        call.resolve(JSObject().put("ok", true))
    }
}
