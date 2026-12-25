package dk.koertilmandoe.app.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Path
import android.graphics.RectF
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.widget.RemoteViews
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import dk.koertilmandoe.app.MainActivity
import dk.koertilmandoe.app.R
import java.util.concurrent.TimeUnit
import kotlin.math.sqrt

enum class Design(val provider: Class<out AppWidgetProvider>) {
    POSTER(PosterWidget::class.java),
    CLOCK(ClockWidget::class.java);

    fun draw(context: Context, entry: Entry, width: Int, height: Int, corner: Float): Bitmap {
        val picture = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val g = Canvas(picture)
        g.clipPath(Path().apply { addRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), corner, corner, Path.Direction.CW) })
        when (this) {
            POSTER -> Poster(context, entry).draw(g, width.toFloat(), height.toFloat())
            CLOCK -> Clock(entry).draw(g, width.toFloat(), height.toFloat())
        }
        return picture
    }
}

/** Two designs, side by side where you add a widget. */
class PosterWidget : MandoWidget()
class ClockWidget : MandoWidget()

abstract class MandoWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = Widgets.start(context)
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = Widgets.drawAll(context)
    override fun onDeleted(context: Context, ids: IntArray) = ids.forEach { Widgets.forget(context, it) }
    override fun onDisabled(context: Context) = Widgets.stopIfNone(context)
}

/** Redraws from the numbers the phone already has, when the answer or the dot should move. */
class Tick : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = Widgets.drawAll(context)
}

class Fetch(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    override fun doWork(): Result {
        val stations = Widgets.all(applicationContext).map { Widgets.station(applicationContext, it.second) }.distinct()
        val done = stations.map { runCatching { Feed.load(applicationContext, it) }.isSuccess }
        Widgets.drawAll(applicationContext)
        return if (done.all { it }) Result.success() else Result.retry()
    }
}

object Widgets {
    private const val EVERY = "widgets"
    private const val SOON = "widgets-soon"
    private const val TEN_MINUTES = 600_000L

    private fun choices(context: Context) = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)
    fun station(context: Context, id: Int) = Station.of(choices(context).getString("station.$id", null))
    fun choose(context: Context, id: Int, station: Station) = choices(context).edit().putString("station.$id", station.id).apply()
    fun levelFirst(context: Context, id: Int) = choices(context).getBoolean("level.$id", true)
    fun chooseLevelFirst(context: Context, id: Int, yes: Boolean) = choices(context).edit().putBoolean("level.$id", yes).apply()
    fun forget(context: Context, id: Int) = choices(context).edit().remove("station.$id").remove("level.$id").apply()

    fun all(context: Context): List<Pair<Design, Int>> {
        val manager = AppWidgetManager.getInstance(context)
        return Design.entries.flatMap { d -> manager.getAppWidgetIds(ComponentName(context, d.provider)).map { d to it } }
    }

    /**
     * WorkManager switching its own parts on and off makes Android ask for an
     * update again, so this must be harmless to repeat: the standing job is kept,
     * and a fetch is only added when a widget has no fresh numbers.
     */
    fun start(context: Context) {
        val every = PeriodicWorkRequestBuilder<Fetch>(15, TimeUnit.MINUTES).setConstraints(online).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(EVERY, ExistingPeriodicWorkPolicy.KEEP, every)
        drawAll(context)
        val now = System.currentTimeMillis()
        if (all(context).any { Feed.saved(context, station(context, it.second))?.step(now) == null }) fetchSoon(context)
    }

    fun fetchSoon(context: Context) {
        if (all(context).isEmpty()) return
        WorkManager.getInstance(context).enqueueUniqueWork(SOON, ExistingWorkPolicy.KEEP, OneTimeWorkRequestBuilder<Fetch>().setConstraints(online).build())
    }

    fun stopIfNone(context: Context) {
        if (all(context).isEmpty()) WorkManager.getInstance(context).cancelUniqueWork(EVERY)
    }

    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    fun drawAll(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        val now = System.currentTimeMillis()
        val words = Words(context)
        var wake: Long? = null
        for ((design, id) in all(context)) {
            val entry = Entry(now, Feed.saved(context, station(context, id)), words, design == Design.POSTER && levelFirst(context, id))
            manager.updateAppWidget(id, views(context, design, entry, manager.getAppWidgetOptions(id)))
            val change = entry.feed?.nextChange(now) ?: continue
            // The clock's dot moves every ten minutes, while there is an answer to point at.
            val next = if (design == Design.CLOCK && entry.known) minOf(change, now + TEN_MINUTES) else change
            wake = minOf(wake ?: next, next)
        }
        val alarms = context.getSystemService(AlarmManager::class.java)
        val tick = PendingIntent.getBroadcast(context, 0, Intent(context, Tick::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        // Doesn't wake a sleeping phone: it comes when someone picks it up.
        if (wake == null) alarms.cancel(tick) else alarms.setWindow(AlarmManager.RTC, wake, TEN_MINUTES, tick)
    }

    private fun views(context: Context, design: Design, entry: Entry, options: Bundle): RemoteViews {
        fun one(size: SizeF): RemoteViews {
            val density = context.resources.displayMetrics.density
            val corner = if (Build.VERSION.SDK_INT >= 31) context.resources.getDimension(android.R.dimen.system_app_widget_background_radius) else 20 * density
            var width = size.width * density
            var height = size.height * density
            // Android refuses pictures much bigger than the screen.
            val shrink = minOf(1f, sqrt(1_400_000f / (width * height)))
            width *= shrink
            height *= shrink
            return RemoteViews(context.packageName, R.layout.widget).apply {
                setImageViewBitmap(R.id.picture, design.draw(context, entry, width.toInt(), height.toInt(), corner * shrink))
                setContentDescription(android.R.id.background, entry.spoken)
                val open = Intent(context, MainActivity::class.java)
                setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE))
            }
        }

        val narrow = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).takeIf { it > 0 } ?: 160
        val broad = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH).takeIf { it > 0 } ?: narrow
        val low = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT).takeIf { it > 0 } ?: 160
        val tall = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).takeIf { it > 0 } ?: low
        val upright = SizeF(narrow.toFloat(), tall.toFloat())
        val sideways = SizeF(broad.toFloat(), low.toFloat())
        if (Build.VERSION.SDK_INT >= 31) {
            @Suppress("DEPRECATION")
            val sizes = options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES).orEmpty().distinct().take(4).ifEmpty { listOf(upright) }
            return RemoteViews(sizes.associateWith(::one))
        }
        val turned = context.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        return if (upright == sideways) one(if (turned) sideways else upright) else RemoteViews(one(sideways), one(upright))
    }
}
