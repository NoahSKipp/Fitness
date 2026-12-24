package com.anvil.app

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Keeps the status and navigation bar strips in the app's own background colour. */
@CapacitorPlugin(name = "AnvilSystemBars")
class SystemBarsPlugin : Plugin() {

    @PluginMethod
    fun setTheme(call: PluginCall) {
        val light = call.getBoolean("light", false) == true
        val host = activity as? MainActivity
        host?.runOnUiThread { host.applySystemBars(light) }
        call.resolve()
    }
}
