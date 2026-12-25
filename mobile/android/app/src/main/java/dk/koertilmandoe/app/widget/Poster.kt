package dk.koertilmandoe.app.widget

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import androidx.core.content.ContextCompat
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.withTranslation
import dk.koertilmandoe.app.R
import kotlin.math.min

fun paint(color: Long) = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = (0xff000000 or color).toInt() }

fun ink(face: Typeface, size: Float, color: Long, align: Paint.Align = Paint.Align.LEFT) = TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
    typeface = face
    textSize = size
    this.color = (0xff000000 or color).toInt()
    textAlign = align
}

/** Shrinks the letters when the words don't fit, but never below 60 %. */
fun TextPaint.fit(text: String, width: Float) = apply {
    val wanted = measureText(text)
    if (wanted > width) textSize *= maxOf(width / wanted, 0.6f)
}

/**
 * The travel poster from the sign on the island: the road to the mill, with the
 * car on its way when it's open and waiting at the water's edge when it isn't.
 * Same sheet as ios/App/MandoWidget/Poster.swift: 340 units high, and what a
 * taller widget has over becomes sky.
 */
class Poster(private val context: Context, private val entry: Entry) {
    private enum class Road { OPEN, FLOODED, UNKNOWN }

    private class Palette(
        val sky: Long, val disc: Long, val sand: Long, val sea: Long, val ditch: Long, val road: Long, val edge: Long,
        val grass: Long, val light: Long, val strip: Long, val ripple: Long, val ink: Long, val label: Long,
    )

    private val c = if (entry.night) NIGHT else DAY
    private val medium = ResourcesCompat.getFont(context, R.font.oswald_medium)!!
    private val bold = ResourcesCompat.getFont(context, R.font.oswald_bold)!!

    fun draw(g: Canvas, width: Float, height: Float) {
        val wide = isWide(width, height)
        val scale = min(height / 340f, width / if (wide) 640f else 330f)
        val w = width / scale
        val spare = height / scale - 340f
        g.save()
        g.scale(scale, scale)
        g.drawRect(0f, 0f, w, 340f + spare, paint(c.sky))
        g.withTranslation(0f, spare) { scene(g, w, wide) }
        g.withTranslation(0f, spare * 0.35f) { answer(g, w, wide) }
        g.withTranslation(0f, spare) { strip(g, w, wide) }
        g.restore()
    }

    private fun answer(g: Canvas, w: Float, wide: Boolean) {
        val a = entry.answer
        val left = if (wide) 34f else 26f
        val room = w - 2 * left
        // Tops are where the line would start if it were as tall as its letters' size.
        fun line(text: String, face: Typeface, size: Float, color: Long, x: Float, top: Float) =
            g.drawText(text, x, top + size * 0.952f, ink(face, size, color).fit(text, room))

        val level = entry.first
        if (level != null) {
            val size = if (wide) 112f else 94f
            line(level.at, medium, if (wide) 30f else 27f, c.label, left, 24f)
            line(level.cm, bold, size, c.ink, left - 2, 58f)
            val x = left + ink(bold, size, c.ink).measureText(level.cm) + 8
            line("cm", medium, size * 0.36f, c.ink, x, 58f + size * 0.61f)
            level.rising?.let { arrow(g, x + 2, 58f + size * 0.24f, size * 0.24f, it) }
        } else if (a.time != null) {
            line(a.lead, medium, if (wide) 30f else 27f, c.label, left, 24f)
            line(a.time, bold, if (wide) 112f else 94f, c.ink, left - 2, 58f)
        } else {
            line(a.badge, bold, if (wide) 44f else 38f, c.ink, left, 26f)
            val size = if (wide) 28f else 25f
            // Stops short of the mill.
            val lead = StaticLayout.Builder.obtain(a.lead, 0, a.lead.length, ink(medium, size, c.ink), if (wide) 380 else 214)
                .setAlignment(Layout.Alignment.ALIGN_NORMAL).setIncludePad(false).setMaxLines(3).setEllipsize(TextUtils.TruncateAt.END)
                .setLineSpacing(0f, 0.9f).build()
            g.withTranslation(left, (if (wide) 82f else 76f) - size * 0.2f) { lead.draw(g) }
        }
    }

    /** Which way the water is going. */
    private fun arrow(g: Canvas, x: Float, y: Float, size: Float, up: Boolean) {
        val pen = paint(c.ink).apply {
            style = Paint.Style.STROKE
            strokeWidth = size * 0.19f
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        val tip = if (up) 0f else size
        val path = Path().apply {
            moveTo(0f, size - tip)
            lineTo(size, tip)
            moveTo(size * 0.25f, tip)
            lineTo(size, tip)
            lineTo(size, if (up) size * 0.75f else size * 0.25f)
        }
        g.withTranslation(x, y) { drawPath(path, pen) }
    }

    private fun strip(g: Canvas, w: Float, wide: Boolean) {
        val left = if (wide) 34f else 26f
        val parts = (entry.first?.answer ?: entry.level).let { if (wide) listOf(it, entry.limitCm, entry.next) else listOf(it, entry.limit) }.filterNotNull()
        if (parts.isEmpty()) return
        val pen = ink(medium, 22f, 0xfbf5e6)
        val gap = 10f
        val wanted = parts.sumOf { pen.measureText(it).toDouble() }.toFloat() + gap * (parts.size - 1)
        if (wanted > w - 2 * left) pen.textSize *= maxOf((w - 2 * left) / wanted, 0.7f)
        val spread = (w - 2 * left - parts.sumOf { pen.measureText(it).toDouble() }.toFloat()) / maxOf(parts.size - 1, 1)
        var x = left
        for (p in parts) {
            g.drawText(p, x, FLOOR + 27f + pen.textSize * 0.4f, pen)
            x += pen.measureText(p) + spread
        }
    }

    private fun scene(g: Canvas, w: Float, wide: Boolean) {
        val top = HORIZON
        fun fill(color: Long, vararg p: Float, alpha: Int = 255) {
            val path = Path().apply {
                moveTo(p[0], p[1])
                for (i in 2 until p.size step 2) lineTo(p[i], p[i + 1])
                close()
            }
            g.drawPath(path, paint(color).apply { this.alpha = alpha })
        }
        fun band(color: Long, from: Float, to: Float) = g.drawRect(0f, from, w, to, paint(color))
        fun picture(id: Int, x: Float, foot: Float, width: Float, ratio: Float) {
            ContextCompat.getDrawable(context, id)!!.mutate().run {
                // Drawables take whole pixels, so draw it big and scale it down.
                setBounds(0, 0, 1000, (1000 * ratio).toInt())
                g.save()
                g.translate(x - width / 2, foot - width * ratio)
                g.scale(width / 1000, width / 1000)
                draw(g)
                g.restore()
            }
        }

        // The sun or the moon behind the mill.
        val mill = w - if (wide) 116f else 50f
        g.drawCircle(mill, top - if (wide) 56f else 28f, if (wide) 84f else 40f, paint(c.disc))
        if (entry.night) {
            val stars = if (wide) listOf(328f to 44f, 258f to 92f, 38f to 40f, 208f to 34f, 300f to 130f) else listOf(34f to 60f, 66f to 92f)
            for ((x, y) in stars) g.drawCircle(w - x, y, 2f, paint(c.disc))
        }

        // The road runs from two points on the floor to one on the horizon.
        val far = if (wide) 452f else 212f
        val near0 = far - if (wide) 190f else 150f
        val near1 = far - if (wide) 10f else 20f
        fun left(y: Float) = far - 3 + (near0 - far + 3) * (y - top) / (FLOOR - top)
        fun right(y: Float) = far + 3 + (near1 - far - 3) * (y - top) / (FLOOR - top)

        // Only an answer of "go" draws the road open.
        val road = when (entry.answer.tone) {
            Tone.GO -> Road.OPEN
            Tone.NO, Tone.CHECK -> Road.FLOODED
            Tone.QUIET -> Road.UNKNOWN
        }
        when (road) {
            Road.OPEN -> {
                band(c.sea, top, FLOOR)
                val edges = listOf(top, top + 8, top + 20, top + 40, top + 66, FLOOR)
                for (i in 0 until 5) {
                    val y0 = edges[i]
                    val y1 = edges[i + 1]
                    if (i % 2 == 1) {
                        band(c.sand, y0, y1)
                        continue
                    }
                    val pool = far * 0.35f
                    fill(c.sand, 0f, y0, left(y0) - pool * 0.5f, y0, left(y1) - pool, y1, 0f, y1)
                    fill(c.sand, right(y0) + pool * 0.7f, y0, w, y0, w, y1, right(y1) + pool, y1)
                }
                fill(c.ditch, far - 5, top, far + 8, top, near1 + 44, FLOOR, near0 - 34, FLOOR)
                fill(c.edge, far - 3, top, far + 5, top, near1 + 16, FLOOR, near0 - 10, FLOOR)
                fill(c.road, far - 3, top, far + 3, top, near1, FLOOR, near0, FLOOR)
            }
            Road.FLOODED -> {
                band(c.sea, top, FLOOR)
                val shore = top + if (wide) 28f else 33f
                val a = left(shore)
                val b = right(shore)
                fill(c.ditch, far - 3, top, far + 3, top, b, shore, a, shore, alpha = 115)
                val ripples = if (wide) WIDE_RIPPLES else SMALL_RIPPLES
                for ((x, y, length) in ripples) g.drawRoundRect(RectF(x, y, x + length, y + 3), 1.5f, 1.5f, paint(c.ripple))
                fill(c.edge, a - 6, shore, b + 7, shore, near1 + 16, FLOOR, near0 - 10, FLOOR)
                fill(c.road, a, shore, b, shore, near1, FLOOR, near0, FLOOR)
                g.drawRoundRect(RectF(a - 16, shore - 2, b + 18, shore + 3), 2.5f, 2.5f, paint(0xfbf5e6))
            }
            // Nothing about the water or the road: we don't know.
            Road.UNKNOWN -> band(c.sand, top, FLOOR)
        }

        // Mandø.
        val shore = far - if (wide) 200f else 110f
        fill(c.grass, shore, top + 1, shore + 34, top - 9, w, top - 9, w, top + 1)
        fill(c.light, shore + 34, top - 9, w, top - 9, w, top - 6, shore + 24, top - 6)
        if (road != Road.UNKNOWN) fill(c.road, far - 3, top + 1, far + 3, top + 1, far + 2, top - 9, far - 1, top - 9)
        picture(R.drawable.mill, mill, top - 8, if (wide) 111f else 58f, 222f / 198f)

        if (road != Road.UNKNOWN) {
            val y = if (road == Road.OPEN) 260f else 281f
            picture(R.drawable.car, (left(y - 5) + right(y - 5)) / 2 + 5, y, (if (wide) 63f else 52f) * if (road == Road.OPEN) 0.92f else 1f, 92f / 112f)
        }
        band(c.strip, FLOOR, 341f)
    }

    companion object {
        private const val HORIZON = 196f
        /** Where the picture ends and the strip with the numbers begins. */
        private const val FLOOR = 286f

        fun isWide(width: Float, height: Float) = width / height > 1.55f

        private val DAY = Palette(0xf3e3bf, 0xe9992f, 0xd9c08c, 0x2c7a74, 0x1f5f60, 0xf7ecd0, 0x7d5a38, 0x8c9a3f, 0xb3b95a, 0x1f5f60, 0x6fb3a6, 0x1d2b33, 0x9a3522)
        private val NIGHT = Palette(0x15293a, 0xf1dfb4, 0x8a7f63, 0x1b4a55, 0x123640, 0xd9cfb4, 0x5b4a35, 0x4a5a34, 0x667445, 0x0e1e2b, 0x3f7c86, 0xf6ecd2, 0xf0b45a)
        private val WIDE_RIPPLES = listOf(Triple(30f, 214f, 110f), Triple(200f, 226f, 60f), Triple(540f, 240f, 90f), Triple(620f, 226f, 80f), Triple(60f, 250f, 90f), Triple(330f, 208f, 40f))
        private val SMALL_RIPPLES = listOf(Triple(20f, 212f, 60f), Triple(250f, 222f, 70f), Triple(60f, 232f, 50f), Triple(280f, 250f, 46f), Triple(10f, 262f, 40f))
    }
}
