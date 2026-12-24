package com.anvil.app

import android.Manifest
import android.content.Intent
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "SocialNotifications",
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")]
)
class SocialNotificationsPlugin : Plugin() {

    private fun resolveAllowed(call: PluginCall) {
        call.resolve(JSObject().put("allowed", NotificationManagerCompat.from(context).areNotificationsEnabled()))
    }

    @PluginMethod
    fun enable(call: PluginCall) {
        SocialNotifyWorker.schedule(context)
        resolveAllowed(call)
    }

    @PluginMethod
    fun disable(call: PluginCall) {
        SocialNotifyWorker.cancel(context)
        SocialNotifier.forget(context)
        call.resolve()
    }

    @PluginMethod
    fun clearShown(call: PluginCall) {
        SocialNotifier.clearShown(context)
        call.resolve()
    }

    @PluginMethod
    fun status(call: PluginCall) = resolveAllowed(call)

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) resolveAllowed(call)
        else requestPermissionForAlias("notifications", call, "permissionResult")
    }

    @PermissionCallback
    private fun permissionResult(call: PluginCall) = resolveAllowed(call)

    @PluginMethod
    fun openSettings(call: PluginCall) {
        try {
            context.startActivity(
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            call.resolve()
        } catch (e: Exception) {
            call.reject("Could not open the notification settings: ${e.message}")
        }
    }
}
