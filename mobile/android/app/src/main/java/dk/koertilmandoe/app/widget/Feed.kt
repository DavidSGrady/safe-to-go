package dk.koertilmandoe.app.widget

import android.content.Context
import dk.koertilmandoe.app.R
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.abs

enum class Station(val id: String, val label: Int) {
    // The website's own default comes first.
    RIBE("9006701", R.string.ribe),
    MANDO("9007101", R.string.mando);

    companion object {
        fun of(id: String?) = entries.find { it.id == id } ?: RIBE
    }
}

/**
 * Mirrors `WidgetFeed` in src/lib/widget.ts. The server decides what to say and
 * when; nothing in here works out whether the road is open. Times are epoch ms.
 */
class Feed(
    val station: String,
    val validUntil: Long,
    val limit: Int,
    val measured: Measured?,
    val steps: List<Step>,
    val windows: List<Window>,
    val sun: List<Sun>,
    val curve: List<Point> = emptyList(),
) {
    enum class State { GO, DUE, WAIT, NONE, UNKNOWN }
    data class Step(val from: Long, val state: State, val time: Long?)
    data class Measured(val t: Long, val cm: Int)
    data class Window(val start: Long, val deadline: Long?)
    data class Point(val t: Long, val cm: Int)
    data class Sun(val rise: Long, val set: Long)

    /** Null once the numbers are too old to give an answer. */
    fun step(at: Long): Step? = if (at >= validUntil) null else steps.lastOrNull { it.from <= at } ?: steps.firstOrNull()

    fun isNight(at: Long) = sun.none { at in it.rise..it.set }

    /** Up or down from the measurement, as the curve runs over the half hour after it; null when it stands still. */
    val rising: Boolean? get() {
        val from = measured ?: return null
        val then = curve.filter { it.t > from.t }.minByOrNull { abs(it.t - from.t - 1_800_000) } ?: return null
        return if (then.t - from.t > 3_600_000 || abs(then.cm - from.cm) < 2) null else then.cm > from.cm
    }

    /** When the widget next has something else to say. */
    fun nextChange(after: Long): Long? =
        (steps.map { it.from } + sun.flatMap { listOf(it.rise, it.set) } + validUntil).filter { it > after }.minOrNull()

    companion object {
        fun parse(text: String): Feed {
            val o = JSONObject(text)
            return Feed(
                station = o.getString("station"),
                validUntil = o.getDouble("validUntil").toLong(),
                limit = o.getInt("limit"),
                measured = o.optJSONObject("measured")?.let { Measured(it.time("t")!!, it.getInt("cm")) },
                steps = o.getJSONArray("steps").each { Step(it.time("from")!!, State.valueOf(it.getString("state").uppercase()), it.time("time")) },
                windows = o.getJSONArray("windows").each { Window(it.time("start")!!, it.time("deadline")) },
                sun = o.getJSONArray("sun").each { Sun(it.time("rise")!!, it.time("set")!!) },
                curve = o.optJSONArray("curve")?.each { Point(it.time("t")!!, it.getInt("cm")) }.orEmpty(),
            )
        }

        private fun JSONObject.time(key: String): Long? = if (isNull(key)) null else getDouble(key).toLong()
        private fun <T> JSONArray.each(make: (JSONObject) -> T) = (0 until length()).map { make(getJSONObject(it)) }

        private fun shelf(context: Context) = context.getSharedPreferences("feed", Context.MODE_PRIVATE)

        fun load(context: Context, station: Station) {
            val url = URL("${context.getString(R.string.site_url)}/api/widget?station=${station.id}")
            val link = url.openConnection() as HttpURLConnection
            try {
                link.connectTimeout = 15_000
                link.readTimeout = 15_000
                link.useCaches = false
                if (link.responseCode != 200) throw IOException("widget feed answered ${link.responseCode}")
                val text = link.inputStream.bufferedReader().use { it.readText() }
                parse(text)
                shelf(context).edit().putString(station.id, text).apply()
            } finally {
                link.disconnect()
            }
        }

        /** The last one that arrived. It still goes quiet at its own `validUntil`. */
        fun saved(context: Context, station: Station): Feed? =
            shelf(context).getString(station.id, null)?.let { runCatching { parse(it) }.getOrNull() }
    }
}
