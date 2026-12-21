package com.anvil.app

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject

@CapacitorPlugin(name = "AnvilWidgets")
class WidgetsPlugin : Plugin() {

    @PluginMethod
    fun syncWidgetData(call: PluginCall) {
        try {
            val raw = call.getString("json")
            if (!raw.isNullOrBlank()) {
                WidgetDataStore.saveFromJson(context, JSONObject(raw))
            } else if (call.data != null) {
                WidgetDataStore.saveFromJson(context, JSONObject(call.data.toString()))
            }
            WidgetDataStore.updateAllWidgets(context)
            val ret = JSObject()
            ret.put("ok", true)
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("Failed to sync widget data: ${e.message}")
        }
    }

    @PluginMethod
    fun clearWidgetData(call: PluginCall) {
        try {
            WidgetDataStore.clear(context)
            val ret = JSObject()
            ret.put("ok", true)
            call.resolve(ret)
        } catch (e: Exception) {
            call.reject("Failed to clear widget data: ${e.message}")
        }
    }

    @PluginMethod
    fun getWidgetStatus(call: PluginCall) {
        val mgr = AppWidgetManager.getInstance(context)
        val calIds = mgr.getAppWidgetIds(ComponentName(context, WorkoutCalendarWidgetProvider::class.java))
        val nutIds = mgr.getAppWidgetIds(ComponentName(context, NutritionWidgetProvider::class.java))
        val quickIds = mgr.getAppWidgetIds(ComponentName(context, QuickActionsWidgetProvider::class.java))
        val snap = WidgetDataStore.load(context)

        val ret = JSObject()
        ret.put("pinSupported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && mgr.isRequestPinAppWidgetSupported)
        ret.put("calendarCount", calIds.size)
        ret.put("nutritionCount", nutIds.size)
        ret.put("quickActionsCount", quickIds.size)
        ret.put("lastUpdatedMs", snap.lastUpdatedMs)
        call.resolve(ret)
    }

    @PluginMethod
    fun requestPinWidget(call: PluginCall) {
        val type = call.getString("type") ?: "calendar"
        val providerClass = when (type) {
            "nutrition" -> NutritionWidgetProvider::class.java
            "quick_actions" -> QuickActionsWidgetProvider::class.java
            else -> WorkoutCalendarWidgetProvider::class.java
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            val ret = JSObject()
            ret.put("supported", false)
            ret.put("requested", false)
            call.resolve(ret)
            return
        }

        val mgr = AppWidgetManager.getInstance(context)
        if (!mgr.isRequestPinAppWidgetSupported) {
            val ret = JSObject()
            ret.put("supported", false)
            ret.put("requested", false)
            call.resolve(ret)
            return
        }

        val provider = ComponentName(context, providerClass)
        val requested = mgr.requestPinAppWidget(provider, null, null)
        val ret = JSObject()
        ret.put("supported", true)
        ret.put("requested", requested)
        call.resolve(ret)
    }

    @PluginMethod
    fun getPendingWidgetAction(call: PluginCall) {
        val action = MainActivity.consumePendingWidgetAction()
        val ret = JSObject()
        ret.put("action", action)
        call.resolve(ret)
    }
}
