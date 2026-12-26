package dk.koertilmandoe.app

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Build
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import dk.koertilmandoe.app.widget.Design
import dk.koertilmandoe.app.widget.StationActivity
import dk.koertilmandoe.app.widget.Widgets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.regex.Pattern

/** Opens the app, puts both widgets on the Home Screen the way a person would, and photographs each step. */
@RunWith(AndroidJUnit4::class)
class HomeScreenTest {
    private val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
    private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext
    private fun keep(name: String) = device.takeScreenshot(File(File(context.filesDir, "pictures").apply { mkdirs() }, "$name.png"))

    private fun find(words: String, wait: Long): UiObject2? {
        val name = Pattern.compile(Pattern.quote(words) + "( .*)?")
        // What Android remembers of a web page can be from before a panel opened.
        if (Build.VERSION.SDK_INT >= 34) InstrumentationRegistry.getInstrumentation().uiAutomation.clearCache()
        // Web pages give a button without words, like the menu's, a description instead.
        return device.wait(Until.findObject(By.pkg(context.packageName).text(name)), wait)
            ?: device.wait(Until.findObject(By.pkg(context.packageName).desc(name)), wait)
    }

    private fun tap(words: String) {
        // The web page can redraw between finding a button and pressing it, which makes the found one stale.
        repeat(3) {
            try {
                return press(words)
            } catch (_: StaleObjectException) {
                Thread.sleep(500)
            }
        }
        press(words)
    }

    private fun press(words: String) {
        var found = find(words, 4_000)
        // The web view can be slow to tell about a panel that just opened: open it again.
        if (found == null && words != "Menu") {
            repeat(2) { tap("Menu"); Thread.sleep(1_500) }
            found = find(words, 6_000)
        }
        if (found == null) {
            keep("missing-${words.replace(' ', '-')}")
            // What a screen reader would find there instead.
            val tree = File(context.filesDir, "tree.xml").also(device::dumpWindowHierarchy).readText()
            throw AssertionError("Can't find $words among: " + Regex("(?:text|content-desc)=\"([^\"]+)\"").findAll(tree).map { it.groupValues[1] }.joinToString(" | ").take(400))
        }
        found.click()
    }

    /** Waits until the page below the menu button has been drawn, and tells how long that took. */
    private fun waitForPage(name: String): Long {
        val start = SystemClock.uptimeMillis()
        // The page before stays up for a moment.
        Thread.sleep(3_000)
        while (SystemClock.uptimeMillis() - start < 15_000) {
            val screen = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot().copy(Bitmap.Config.ARGB_8888, false)
            // An empty page is one flat colour from under the menu button to above the navigation bar.
            val colours = HashSet<Int>()
            for (y in screen.height / 6 until screen.height * 9 / 10 step 12) for (x in 0 until screen.width step 12) colours.add(screen.getPixel(x, y))
            if (colours.size > 8) break
            keep("empty-$name")
            Thread.sleep(500)
        }
        Thread.sleep(500)
        return SystemClock.uptimeMillis() - start
    }

    /** The poster's settings: the time largest, and back. */
    private fun settings(id: Int) {
        assertTrue("The water level should be largest to begin with", Widgets.levelFirst(context, id))
        for ((choice, level) in listOf("Tid" to false, "Vandstand" to true)) {
            context.startActivity(Intent(context, StationActivity::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            tap(choice)
            Thread.sleep(500)
            keep("settings-$choice")
            tap("OK")
            Thread.sleep(2_000)
            assertEquals(level, Widgets.levelFirst(context, id))
            device.pressHome()
            Thread.sleep(2_000)
            keep("home-$choice")
        }
    }

    @Test
    fun appAndWidgets() {
        context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Thread.sleep(25_000)
        keep("app-1")
        device.swipe(device.displayWidth / 2, device.displayHeight * 3 / 4, device.displayWidth / 2, device.displayHeight / 4, 20)
        Thread.sleep(2_000)
        keep("app-2")

        val manager = AppWidgetManager.getInstance(context)
        // Through the app's own menu, as a person would.
        for ((design, button) in listOf(Design.POSTER to "Tilføj plakaten", Design.CLOCK to "Tilføj uret")) {
            tap("Menu")
            Thread.sleep(1_000)
            keep("menu-${design.name.lowercase()}")
            tap(button)
            Thread.sleep(4_000)
            keep("add-${design.name.lowercase()}")
            val words = Pattern.compile("(?i)(add to home screen|add automatically|add|føj til startskærm|tilføj.*)")
            val add = device.wait(Until.findObject(By.text(words).pkg(Pattern.compile("(?!${Pattern.quote(context.packageName)}).*"))), 10_000)
            assertNotNull("No button to add the widget", add)
            add.click()
            Thread.sleep(3_000)
            tap("Menu")
        }
        for ((page, name) in listOf("Kort svar" to "short", "Kalender" to "calendar", "Nyt" to "new", "Standard" to "standard")) {
            tap("Menu")
            tap(page)
            val slow = waitForPage(name)
            keep("page-$name")
            assertTrue("$name was still empty after $slow ms", slow < 15_000)
        }
        for (colour in listOf("Mørk", "System")) {
            tap("Menu")
            tap(colour)
            Thread.sleep(1_000)
            keep("colour-$colour")
            tap("Menu")
        }
        device.pressHome()
        Thread.sleep(20_000)
        keep("home-1")
        settings(manager.getAppWidgetIds(ComponentName(context, Design.POSTER.provider)).single())
        device.swipe(device.displayWidth * 4 / 5, device.displayHeight / 2, device.displayWidth / 5, device.displayHeight / 2, 20)
        Thread.sleep(3_000)
        keep("home-2")
        for (design in Design.entries) assertEquals(1, manager.getAppWidgetIds(ComponentName(context, design.provider)).size)
    }
}
