package com.anvil.app

import android.Manifest
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "WorkoutNotification",
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")]
)
class WorkoutNotificationPlugin : Plugin() {
    companion object {
        @Volatile
        var activePlugin: WorkoutNotificationPlugin? = null
    }

    override fun load() {
        super.load()
        activePlugin = this
    }

    override fun handleOnDestroy() {
        if (activePlugin === this) activePlugin = null
        super.handleOnDestroy()
    }

    fun emitPending() {
        notifyListeners("restActionPending", JSObject())
    }

    @PluginMethod
    fun show(call: PluginCall) {
        val state = WorkoutNotifier.State(
            workoutTitle = call.getString("workoutTitle") ?: "",
            exercise = call.getString("exercise") ?: "Workout",
            detail = call.getString("detail") ?: "",
            restEndsAt = (call.getDouble("restEndsAt") ?: 0.0).toLong(),
            restTotalSeconds = call.getInt("restTotalSeconds") ?: 0,
            imageUrl = call.getString("imageUrl") ?: "",
            workoutStartedAt = (call.getDouble("workoutStartedAt") ?: 0.0).toLong(),
        )
        WorkoutNotifier.show(context, state)
        call.resolve()
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        WorkoutNotifier.cancel(context)
        call.resolve()
    }

    @PluginMethod
    fun drain(call: PluginCall) {
        val arr = JSArray()
        WorkoutNotifier.drainActions(context).forEach { arr.put(it) }
        call.resolve(JSObject().put("actions", arr))
    }

    @PluginMethod
    fun ensurePermission(call: PluginCall) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true))
        } else {
            requestPermissionForAlias("notifications", call, "permissionResult")
        }
    }

    @PermissionCallback
    private fun permissionResult(call: PluginCall) {
        call.resolve(JSObject().put("granted", getPermissionState("notifications") == PermissionState.GRANTED))
    }
}
