package dk.koertilmandoe.app.widget

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.text.TextPaint
import dk.koertilmandoe.app.R
import java.time.Instant
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * A twelve-hour clock whose ring is the next twelve hours: green when you can
 * set off, blue when you can't, and a red dot for now. The same dial as
 * ios/App/MandoWidget/Dial.swift, 340 units across.
 */
class Clock(private val entry: Entry) {
    private val night = entry.night
    private val back = if (night) 0x101719L else 0xfbfbf8L
    private val strong = if (night) 0xf5f7f6L else 0x12262cL
    private val soft = if (night) 0xa9b7baL else 0x54676dL
    private val regular = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    private val bold = Typeface.create("sans-serif", Typeface.BOLD)

    fun draw(g: Canvas, width: Float, height: Float) {
        g.drawRect(0f, 0f, width, height, paint(back))
        val wide = Poster.isWide(width, height)
        val u = min(height / 340f, width / if (wide) 640f else 340f)
        g.save()
        g.scale(u, u)
        val w = width / u
        val h = height / u
        g.translate(if (wide) 0f else (w - 340) / 2, (h - 340) / 2)
        ring(g)
        centre(g)
        if (wide) {
            // On a very wide widget the rows stay near the dial.
            g.translate(364f, 0f)
            list(g, min(w - 364 - 34, 460f))
        }
        g.restore()
    }

    private fun angle(t: Long): Float {
        val c = Instant.ofEpochMilli(t).atZone(Words.ZONE)
        return (c.hour % 12 * 60 + c.minute) / 720f * 360f
    }

    private fun ring(g: Canvas) {
        val box = RectF(MID - R0, MID - R0, MID + R0, MID + R0)
        fun arc(from: Long, to: Long, color: Long) = g.drawArc(box, angle(from) - 90, (to - from) / 43_200_000f * 360f, false, brush(color))
        fun x(a: Float, r: Float) = MID + r * sin(a / 180 * PI).toFloat()
        fun y(a: Float, r: Float) = MID - r * cos(a / 180 * PI).toFloat()

        val end = entry.now + SPAN
        if (entry.known) arc(entry.now, end, if (night) 0x2d6f86 else 0x9cc7d4)
        else g.drawCircle(MID, MID, R0, brush(if (night) 0x3a4447 else 0xd9dddb))
        for (hour in 0 until 12) {
            val long = hour % 3 == 0
            val a = hour * 30f
            val pen = paint(if (night) 0x7d8d91 else 0x7b8b8f).apply { strokeWidth = if (long) 5f else 3f; strokeCap = Paint.Cap.ROUND }
            val inner = if (long) 98f else 104f
            g.drawLine(x(a, 112f), y(a, 112f), x(a, inner), y(a, inner), pen)
        }
        if (!entry.known) return
        for (o in entry.openings) if (o.from < end) {
            arc(o.from, min(o.to, end), if (o.sure) (if (night) 0x4fd08a else 0x1c8a52) else if (night) 0xf0b45a else 0xd98a1c)
        }
        val a = angle(entry.now)
        g.drawCircle(x(a, R0), y(a, R0), 19f, paint(back))
        g.drawCircle(x(a, R0), y(a, R0), 13f, paint(0xe8513a))
    }

    private fun brush(color: Long) = paint(color).apply { style = Paint.Style.STROKE; strokeWidth = 26f }

    private class Line(val text: String, val pen: TextPaint, val height: Float)

    private fun centre(g: Canvas) {
        val a = entry.answer
        val lines = mutableListOf<Line>()
        fun add(text: String, face: Typeface, size: Float, color: Long, width: Float, height: Float = size * 1.2f) {
            lines += Line(text, ink(face, size, color, Paint.Align.CENTER).fit(text, width), height)
        }
        if (a.time != null) {
            for (part in wrap(a.lead, ink(regular, 23f, soft), 140f, 2)) add(part, regular, 23f, soft, 150f)
            add(a.time, bold, 66f, strong, 180f, 64f)
        } else {
            for (part in wrap(a.badge, ink(bold, 32f, strong), 172f, 3)) add(part, bold, 32f, strong, 172f)
            add("", regular, 8f, soft, 1f, 8f)
        }
        entry.level?.let { add(it, bold, 21f, strong, 158f) }
        entry.limit?.let { add(it, regular, 20f, soft, 130f) }

        var y = MID - lines.sumOf { it.height.toDouble() }.toFloat() / 2
        for (l in lines) {
            // Centres the capitals and digits in their line.
            g.drawText(l.text, MID, y + l.height / 2 + l.pen.textSize * 0.355f, l.pen)
            y += l.height
        }
    }

    /** As few lines as fit the width, broken where they come out most alike: "Kør senest / i morgen". */
    private fun wrap(text: String, pen: TextPaint, width: Float, most: Int): List<String> {
        fun split(words: List<String>, count: Int): List<List<String>> =
            if (count == 1) listOf(listOf(words.joinToString(" ")))
            else (1..words.size - count + 1).flatMap { n -> split(words.drop(n), count - 1).map { listOf(words.take(n).joinToString(" ")) + it } }
        fun widest(lines: List<String>) = lines.maxOf(pen::measureText)

        val words = text.split(" ")
        val best = (1..min(most, words.size)).map { count -> split(words, count).minBy(::widest) }
        return best.firstOrNull { widest(it) <= width } ?: best.last()
    }

    private fun list(g: Canvas, width: Float) {
        val trips = entry.trips
        val words = entry.words
        fun put(text: String, x: Float, y: Float, face: Typeface, size: Float, color: Long, room: Float, align: Paint.Align = Paint.Align.LEFT) =
            g.drawText(text, x, y, ink(face, size, color, align).fit(text, room))
        if (trips.isEmpty()) {
            val pen = ink(regular, 28f, strong)
            val lines = wrap(entry.answer.lead, pen, width, 4)
            lines.forEachIndexed { i, l -> put(l, 0f, MID + 10 + (i - (lines.size - 1) / 2f) * 36, regular, 28f, strong, width) }
            return
        }
        val from = width - 192
        val row = 50f
        var y = MID - (34 + trips.size * row + 40) / 2
        put(words.say(R.string.from), from, y + 20, regular, 21f, soft, 100f)
        put(words.say(R.string.latest), width, y + 20, regular, 21f, soft, 88f, Paint.Align.RIGHT)
        y += 34
        for (t in trips) {
            put(t.day, 0f, y + 34, regular, 24f, strong, from - 10)
            put(t.from, from, y + 34, regular, 28f, strong, 96f)
            put(t.latest, width, y + 34, bold, 28f, strong, 96f, Paint.Align.RIGHT)
            g.drawRect(0f, y + row - 1.5f, width, y + row, paint(soft).apply { alpha = 90 })
            y += row
        }
        val station = Station.of(entry.feed?.station)
        put(words.say(R.string.measured_at, words.say(station.label)), 0f, y + 36, regular, 21f, soft, width)
    }

    private companion object {
        const val MID = 170f
        const val R0 = 136f
        /** Stops short of a full turn, so the end doesn't run into now. */
        const val SPAN = 40_680_000L
    }
}
