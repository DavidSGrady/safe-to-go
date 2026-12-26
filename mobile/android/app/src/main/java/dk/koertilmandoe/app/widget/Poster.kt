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
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.sin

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
        val shade: Long, val dune: Long, val fence: Long, val twigs: Long, val post: Long, val shadow: Long,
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
        val mill = w - if (wide) 116f else 51f
        g.drawCircle(mill, top - if (wide) 50f else 28f, if (wide) 75f else 42f, paint(c.disc))
        if (entry.night) {
            val stars = if (wide) listOf(328f to 44f, 258f to 92f, 38f to 40f, 208f to 34f, 300f to 130f) else listOf(34f to 60f, 66f to 92f)
            for ((x, y) in stars) g.drawCircle(w - x, y, 2f, paint(c.disc))
        }

        // Only an answer of "go" draws the road open.
        val road = when (entry.answer.tone) {
            Tone.GO -> Road.OPEN
            Tone.NO, Tone.CHECK -> Road.FLOODED
            Tone.QUIET -> Road.UNKNOWN
        }

        // The road to the island as in the film about it: seen from behind the car, in metres.
        // x is to the right of the road's middle, y above it, z away from us.
        val far = w * if (wide) 0.54f else 0.578f
        fun px(x: Float, z: Float) = far + FOCUS * (x - 1.2f) / z
        fun py(y: Float, z: Float) = top + FOCUS * (EYE - y) / z
        /** A strip from z0 to z1 along the road, between two lines at their own heights. */
        fun strip(color: Long, x0: Float, y0: Float, x1: Float, y1: Float, z0: Float, z1: Float, alpha: Int = 255) =
            fill(color, px(x0, z0), py(y0, z0), px(x1, z0), py(y1, z0), px(x1, z1), py(y1, z1), px(x0, z1), py(y0, z1), alpha = alpha)
        fun lane(to: Float) {
            strip(c.edge, -4.1f, FLATS, -2.6f, 0f, 7f, to)
            strip(c.edge, 2.6f, 0f, 4.1f, FLATS, 7f, to)
            strip(c.road, -2.6f, 0f, 2.6f, 0f, 7f, to)
        }
        when (road) {
            Road.OPEN -> {
                band(c.sea, top, FLOOR)
                // Rows of brushwood fences across the flats, the farthest first. Some fields are dry, some still hold water.
                for (row in 16 downTo 0) {
                    val z = row * 17f - 2
                    val near = maxOf(z, 7.5f)
                    for (side in listOf(-1, 1)) {
                        for (field in 3 downTo 0) {
                            val dry = abs(sin((row * 2 + side) * 12.98 + field * 78.23) * 43758.5) % 1
                            val x = 7.6f + field * 15
                            if (dry >= 0.3) strip(c.sand, side * x, FLATS, side * (x + 15), FLATS, near, z + 17)
                            if (dry > 0.6) strip(c.dune, side * (x + 5.2f), FLATS, side * (x + 12), FLATS, maxOf(z + 6.8f, 7.5f), maxOf(z + 8, 7.5f))
                        }
                        if (z <= 7.6f) continue
                        val a = side * 7.6f
                        val b = side * 67.6f
                        strip(c.twigs, a, FENCE, b, FENCE, z, z + 0.5f)
                        fill(c.fence, px(a, z), py(FENCE, z), px(b, z), py(FENCE, z), px(b, z), py(FLATS, z), px(a, z), py(FLATS, z))
                        if (z < 75) for (i in 0 until 40) {
                            val x = px(side * (8 + i * 1.5f), z)
                            if (x > -5 && x < w + 5) g.drawRect(x, py(FENCE + 0.13f, z), x + maxOf(0.5f, FOCUS * 0.16f / z), py(FLATS, z), paint(c.post))
                        }
                    }
                }
                strip(c.ditch, -7f, FLATS - 0.1f, 7f, FLATS - 0.1f, 7f, AWAY)
                lane(AWAY)
            }
            Road.FLOODED -> {
                band(c.sea, top, FLOOR)
                val ripples = if (wide) WIDE_RIPPLES else SMALL_RIPPLES
                for ((x, y, length) in ripples) g.drawRoundRect(RectF(x * w / if (wide) 728 else 340, y, x * w / (if (wide) 728 else 340) + length, y + 3), 1.5f, 1.5f, paint(c.ripple))
                // Under water from the shore and out.
                strip(c.ditch, -2.6f, 0f, 2.6f, 0f, SHORE, AWAY, alpha = 115)
                lane(SHORE)
                val y = py(0f, SHORE)
                g.drawRoundRect(RectF(px(-3.8f, SHORE), y - 2, px(3.8f, SHORE), y + 3), 2.5f, 2.5f, paint(0xfbf5e6))
            }
            // Nothing about the water or the road: we don't know.
            Road.UNKNOWN -> band(c.sand, top, FLOOR)
        }

        // Mandø behind its dyke, on both sides of the road.
        val shore = far - if (wide) 203f else 120f
        val slope = if (wide) 69f else 47f
        val foot = top + 10
        val crown = top - 4.7f
        fill(c.grass, shore, foot, shore + slope, crown, w, crown, w, foot)
        fill(c.light, shore + slope, crown, w, crown, w, crown + 2.3f, shore + slope * 0.85f, crown + 2.3f)
        fill(c.shade, shore, foot, shore + 7, foot - 1.7f, w, foot - 1.7f, w, foot)
        if (road != Road.UNKNOWN) fill(c.road, far - 7, foot + 0.3f, far + 3.6f, foot + 0.3f, far + 1, crown, far - 4.4f, crown)
        picture(R.drawable.mill, mill, crown + 0.7f, if (wide) 94f else 52f, 222f / 198f)

        if (road != Road.UNKNOWN) {
            val z = 18.5f
            val x = px(-0.25f, z)
            val y = py(0f, z)
            // Its shadow, then the car.
            fill(c.shadow, x + 22, y - 1, x - 27, y + 7, x - 70, y + 7, x - 34, y - 19, x + 9, y - 19)
            picture(R.drawable.car, x + 7, y, 67f, 92f / 112f)
        }
        band(c.strip, FLOOR, 341f)
    }

    companion object {
        private const val HORIZON = 196f
        /** Where the picture ends and the strip with the numbers begins. */
        private const val FLOOR = 286f

        /** The camera: how far it zooms and how high it stands. */
        private const val FOCUS = 466.7f
        private const val EYE = 3.3f
        /** Heights and distances around the road, in metres. */
        private const val FLATS = -1.3f
        private const val FENCE = -0.55f
        private const val SHORE = 50f
        private const val AWAY = 325f

        fun isWide(width: Float, height: Float) = width / height > 1.55f

        private val DAY = Palette(0xf3e3bf, 0xe9992f, 0xd9c08c, 0x2c7a74, 0x1f5f60, 0xf7ecd0, 0x7d5a38, 0x8c9a3f, 0xb3b95a, 0x1f5f60, 0x6fb3a6, 0x1d2b33, 0x9a3522, 0x6d7d31, 0xc9ad76, 0x4a2f22, 0xb9824a, 0x2f1d15, 0xddc796)
        private val NIGHT = Palette(0x15293a, 0xf1dfb4, 0x8a7f63, 0x1b4a55, 0x123640, 0xd9cfb4, 0x5b4a35, 0x4a5a34, 0x667445, 0x0e1e2b, 0x3f7c86, 0xf6ecd2, 0xf0b45a, 0x38472a, 0x776d54, 0x2c2019, 0x7d6040, 0x1c1410, 0x968b6f)
        private val WIDE_RIPPLES = listOf(Triple(30f, 214f, 110f), Triple(200f, 226f, 60f), Triple(540f, 240f, 90f), Triple(620f, 226f, 80f), Triple(60f, 250f, 90f), Triple(330f, 208f, 40f))
        private val SMALL_RIPPLES = listOf(Triple(20f, 212f, 60f), Triple(250f, 222f, 70f), Triple(60f, 232f, 50f), Triple(280f, 250f, 46f), Triple(10f, 262f, 40f))
    }
}
