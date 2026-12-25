package dk.koertilmandoe.app

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.graphics.Color
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import dk.koertilmandoe.app.widget.Design

/** What the pages ask of Android: a widget on the Home Screen (WidgetHelp.vue), and the colour behind the clock (statusBar.ts). */
@CapacitorPlugin(name = "HomeWidgets")
class HomeWidgets : Plugin() {
    @PluginMethod
    fun add(call: PluginCall) {
        val design = Design.entries.find { it.name.equals(call.getString("widget"), ignoreCase = true) }
        val manager = AppWidgetManager.getInstance(context)
        // Some home screens can't be asked; the page then shows the steps instead.
        val asked = design != null && manager.isRequestPinAppWidgetSupported &&
            manager.requestPinAppWidget(ComponentName(context, design.provider), null, null)
        call.resolve(JSObject().put("asked", asked))
    }

    @PluginMethod
    fun behindClock(call: PluginCall) {
        val color = Color.parseColor(call.getString("color") ?: return call.reject("No colour"))
        activity.runOnUiThread {
            activity.window.decorView.setBackgroundColor(color)
            call.resolve()
        }
    }
}
