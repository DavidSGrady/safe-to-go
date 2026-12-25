package dk.koertilmandoe.app.widget

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import dk.koertilmandoe.app.R

/** Which gauge the times come from: reached by holding the widget and choosing its settings. */
class StationActivity : AppCompatActivity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        val answer = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
        setResult(Activity.RESULT_CANCELED, answer)
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()

        val stations = Station.entries
        AlertDialog.Builder(this)
            .setTitle(R.string.station)
            .setSingleChoiceItems(stations.map { getString(it.label) }.toTypedArray(), stations.indexOf(Widgets.station(this, id))) { dialog, i ->
                Widgets.choose(this, id, stations[i])
                setResult(Activity.RESULT_OK, answer)
                Widgets.start(this)
                dialog.dismiss()
            }
            .setOnDismissListener { finish() }
            .show()
    }
}
