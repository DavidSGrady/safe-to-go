package dk.koertilmandoe.app.widget

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import dk.koertilmandoe.app.R

/** The widget's settings, reached by holding it: which gauge the times come from, and what the poster shows largest. */
class StationActivity : AppCompatActivity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        val answer = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
        setResult(Activity.RESULT_CANCELED, answer)
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()

        val edge = (24 * resources.displayMetrics.density).toInt()
        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(edge, edge / 2, edge, 0)
        }
        fun ask(title: Int, choices: List<Int>, chosen: Int): RadioGroup {
            page.addView(TextView(this).apply {
                setText(title)
                textSize = 18f
                setPadding(0, edge / 2, 0, edge / 4)
            })
            val group = RadioGroup(this)
            choices.forEachIndexed { i, label ->
                group.addView(RadioButton(this).apply {
                    this.id = View.generateViewId()
                    setText(label)
                    textSize = 16f
                    minHeight = edge * 2
                    isChecked = i == chosen
                }, RadioGroup.LayoutParams.MATCH_PARENT, RadioGroup.LayoutParams.WRAP_CONTENT)
            }
            page.addView(group)
            return group
        }
        fun RadioGroup.chosen() = indexOfChild(findViewById(checkedRadioButtonId))

        val stations = Station.entries
        val station = ask(R.string.station, stations.map { it.label }, stations.indexOf(Widgets.station(this, id)))
        val poster = Widgets.all(this).any { it == Design.POSTER to id }
        val largest = if (poster) ask(R.string.largest, listOf(R.string.water_level, R.string.time), if (Widgets.levelFirst(this, id)) 0 else 1) else null

        AlertDialog.Builder(this)
            .setView(ScrollView(this).apply { addView(page) })
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(android.R.string.ok) { _, _ ->
                Widgets.choose(this, id, stations[station.chosen()])
                largest?.let { Widgets.chooseLevelFirst(this, id, it.chosen() == 0) }
                setResult(Activity.RESULT_OK, answer)
                Widgets.start(this)
            }
            .setOnDismissListener { finish() }
            .show()
    }
}
