package dk.koertilmandoe.app

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import dk.koertilmandoe.app.widget.Design
import dk.koertilmandoe.app.widget.Entry
import dk.koertilmandoe.app.widget.Feed
import dk.koertilmandoe.app.widget.Tone
import dk.koertilmandoe.app.widget.Words
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.time.Instant
import java.util.Locale

/** Draws the widgets in every state, in both languages, and checks what the phone decides itself. */
@RunWith(AndroidJUnit4::class)
class PicturesTest {
    private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext
    private fun moment(text: String) = Instant.parse(text).toEpochMilli()
    private fun words(language: String): Words {
        val c = Configuration(context.resources.configuration).apply { setLocale(Locale.forLanguageTag(language)) }
        return Words(context.createConfigurationContext(c))
    }

    /** A day at Ribe: low in the morning, over the road from about 14 to 18. */
    private fun feed(now: Long, cm: Int, state: Feed.State, time: Long?) = Feed(
        station = "9006701", validUntil = now + 80 * MINUTE, limit = 50,
        measured = Feed.Measured(now - 10 * MINUTE, cm),
        steps = listOf(Feed.Step(now, state, time)),
        windows = listOf(
            Feed.Window(moment("2026-12-22T05:00:00Z"), moment("2026-12-22T12:05:00Z")),
            Feed.Window(moment("2026-12-22T17:10:00Z"), moment("2026-12-23T00:40:00Z")),
            Feed.Window(moment("2026-12-23T05:35:00Z"), moment("2026-12-23T12:50:00Z")),
            Feed.Window(moment("2026-12-23T18:05:00Z"), null),
        ),
        sun = listOf(Feed.Sun(moment("2026-12-22T07:50:00Z"), moment("2026-12-22T14:55:00Z"))),
        curve = listOf(Feed.Point(now + 20 * MINUTE, cm + if (state == Feed.State.GO) -9 else 9)),
    )

    @Test
    fun pictures() {
        val day = moment("2026-12-22T09:20:00Z")
        val wet = moment("2026-12-22T14:20:00Z")
        val dusk = moment("2026-12-22T17:12:00Z")
        val open = feed(day, -58, Feed.State.GO, moment("2026-12-22T12:05:00Z"))
        val cases = listOf(
            Triple("1-go", day, open),
            Triple("2-wait", wet, feed(wet, 91, Feed.State.WAIT, moment("2026-12-22T17:10:00Z"))),
            Triple("3-due", dusk, feed(dusk, 52, Feed.State.DUE, moment("2026-12-23T00:40:00Z"))),
            Triple("4-go-night", dusk, feed(dusk, 38, Feed.State.GO, moment("2026-12-23T00:40:00Z"))),
            Triple("5-tomorrow", dusk, feed(dusk, 73, Feed.State.WAIT, moment("2026-12-23T05:35:00Z"))),
            Triple("6-old", day + 81 * MINUTE, open),
        )
        val folder = File(context.filesDir, "pictures").apply { mkdirs() }
        // Two by two and four by two on a common phone, then a tall one and a flat one.
        val sizes = listOf(510 to 510, 1092 to 510, 510 to 760, 1092 to 330)
        for (language in listOf("da", "en")) for ((name, now, feed) in cases) {
            val sheet = Bitmap.createBitmap(3 * (sizes.sumOf { it.first } + 40 * sizes.size) + 40, 840, Bitmap.Config.ARGB_8888)
            val g = Canvas(sheet).apply { drawColor(0xff9fb0b8.toInt()) }
            var x = 40f
            for ((design, level) in listOf(Design.POSTER to true, Design.POSTER to false, Design.CLOCK to false)) for ((w, h) in sizes) {
                g.drawBitmap(design.draw(context, Entry(now, feed, words(language), level), w, h, 60f), x, 40f, null)
                x += w + 40
            }
            File(folder, "$language-$name.png").outputStream().use { sheet.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        // The three on the picture of the home screen in Google Play, with the numbers of the pages next to it.
        val store = moment("2026-12-26T09:14:00Z")
        val morning = Feed(
            station = "9006701", validUntil = store + 80 * MINUTE, limit = 50, measured = Feed.Measured(store - 4 * MINUTE, -42),
            steps = listOf(Feed.Step(store, Feed.State.GO, moment("2026-12-26T11:55:00Z"))),
            windows = listOf(
                Feed.Window(moment("2026-12-26T06:05:00Z"), moment("2026-12-26T11:55:00Z")),
                Feed.Window(moment("2026-12-26T19:05:00Z"), moment("2026-12-26T22:38:00Z")),
                Feed.Window(moment("2026-12-27T08:00:00Z"), moment("2026-12-27T11:33:00Z")),
            ),
            sun = listOf(Feed.Sun(moment("2026-12-26T07:52:00Z"), moment("2026-12-26T14:57:00Z"))),
            curve = listOf(Feed.Point(store + 6 * MINUTE, -44)),
        )
        for (language in listOf("da", "en")) for ((name, design, level) in listOf(Triple("wide", Design.POSTER, true), Triple("level", Design.POSTER, false), Triple("clock", Design.CLOCK, false)))
            File(folder, "store-$language-$name.png").outputStream().use {
                design.draw(context, Entry(store, morning, words(language), level), if (name == "wide") 1092 else 510, 510, 60f).compress(Bitmap.CompressFormat.PNG, 100, it)
            }
        val example = Entry(day, open, words("da"), levelFirst = true)
        for (design in Design.entries) File(folder, "preview-${design.name.lowercase()}.png").outputStream().use {
            design.draw(context, example, 440, 440, 60f).compress(Bitmap.CompressFormat.PNG, 100, it)
        }
    }

    @Test
    fun oldNumbersGiveNoAnswer() {
        val now = moment("2026-12-22T09:20:00Z")
        val f = feed(now, -58, Feed.State.GO, moment("2026-12-22T12:05:00Z"))
        assertNotNull(Entry(f.validUntil - 1, f, words("da")).answer.time)
        val late = Entry(f.validUntil, f, words("da"))
        assertEquals(Tone.QUIET, late.answer.tone)
        assertNull(late.answer.time)
        assertNull(late.next)
        assertTrue(late.openings.isEmpty() && late.trips.isEmpty())
        assertEquals(Tone.QUIET, Entry(now, null, words("da")).answer.tone)
        assertEquals(f.validUntil, f.nextChange(now))
        assertNull(Feed("9006701", now, 50, null, emptyList(), emptyList(), emptyList()).nextChange(now))
    }

    @Test
    fun theRingNeverPromisesMoreThanTheAnswer() {
        val now = moment("2026-12-22T09:20:00Z")
        fun sure(state: Feed.State) = Entry(now, feed(now, 40, state, now + 60 * MINUTE), words("da")).openings.map { it.sure }
        assertEquals(listOf(true, true, true, true), sure(Feed.State.GO))
        assertEquals(listOf(false, true, true, true), sure(Feed.State.DUE))
        assertEquals(listOf(true, true, true), sure(Feed.State.WAIT))
    }

    @Test
    fun readsTheServersAnswer() {
        val f = Feed.parse("""{"version":1,"station":"9006701","generatedAt":1797925535317,"validUntil":1797928800000,"limit":50,"measured":{"t":1797923400000,"cm":-26},"steps":[{"from":1797925535317,"state":"go","time":null}],"windows":[{"start":1797901800000,"deadline":null}],"sun":[{"rise":1797926100000.5,"set":1797951600000}],"curve":[{"t":1797915600000,"cm":-53,"measured":true}]}""")
        assertEquals(50, f.limit)
        assertEquals(Feed.State.GO, f.steps[0].state)
        assertNull(f.steps[0].time)
        assertNull(f.windows[0].deadline)
        assertEquals(1797926100000, f.sun[0].rise)
        assertNull(Feed.parse("""{"station":"9006701","validUntil":1,"limit":50,"measured":null,"steps":[],"windows":[],"sun":[]}""").measured)
    }

    private companion object { const val MINUTE = 60_000L }
}
