package dk.koertilmandoe.app

import android.os.Bundle
import com.getcapacitor.BridgeActivity
import dk.koertilmandoe.app.widget.Widgets

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(HomeWidgets::class.java)
        super.onCreate(savedInstanceState)
    }

    override fun onStop() {
        super.onStop()
        // Someone who just saw fresh numbers in here should find the same on the Home Screen.
        Widgets.fetchSoon(this)
    }
}
