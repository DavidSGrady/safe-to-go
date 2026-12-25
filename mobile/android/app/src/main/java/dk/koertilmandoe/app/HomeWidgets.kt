package dk.koertilmandoe.app

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import dk.koertilmandoe.app.widget.Design

/** Lets the pages' menu ask Android to put a widget on the Home Screen (src/components/WidgetHelp.vue). */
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
}
