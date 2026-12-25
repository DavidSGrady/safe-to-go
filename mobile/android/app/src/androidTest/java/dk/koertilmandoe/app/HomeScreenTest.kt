package dk.koertilmandoe.app

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import dk.koertilmandoe.app.widget.Design
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.regex.Pattern

/** Opens the app, puts both widgets on the Home Screen the way a person would, and photographs each step. */
@RunWith(AndroidJUnit4::class)
class HomeScreenTest {
    private val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
    private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext
    private fun keep(name: String) = device.takeScreenshot(File(File(context.getExternalFilesDir(null), "pictures").apply { mkdirs() }, "$name.png"))

    @Test
    fun appAndWidgets() {
        context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Thread.sleep(25_000)
        keep("app-1")
        device.swipe(device.displayWidth / 2, device.displayHeight * 3 / 4, device.displayWidth / 2, device.displayHeight / 4, 20)
        Thread.sleep(2_000)
        keep("app-2")

        val manager = AppWidgetManager.getInstance(context)
        for (design in Design.entries) {
            InstrumentationRegistry.getInstrumentation().runOnMainSync { manager.requestPinAppWidget(ComponentName(context, design.provider), null, null) }
            Thread.sleep(4_000)
            keep("add-${design.name.lowercase()}")
            val add = device.wait(Until.findObject(By.text(Pattern.compile("(?i)(add to home screen|add automatically|add|føj til startskærm|tilføj.*)"))), 10_000)
            assertNotNull("No button to add the widget", add)
            add.click()
            Thread.sleep(3_000)
        }
        device.pressHome()
        Thread.sleep(20_000)
        keep("home-1")
        device.swipe(device.displayWidth * 4 / 5, device.displayHeight / 2, device.displayWidth / 5, device.displayHeight / 2, 20)
        Thread.sleep(3_000)
        keep("home-2")
        for (design in Design.entries) assertEquals(1, manager.getAppWidgetIds(ComponentName(context, design.provider)).size)
    }
}
