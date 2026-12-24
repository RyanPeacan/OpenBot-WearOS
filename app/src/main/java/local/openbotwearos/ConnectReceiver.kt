package local.openbotwearos

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Setup sends the connection over adb. The manifest keeps every other app out. */
class ConnectReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val url = intent.getStringExtra("url") ?: return
        val key = intent.getStringExtra("key") ?: return
        val connection = Connection(url, key)
        context.settings.connection = connection
        Bridge.connection = connection
        resultCode = Activity.RESULT_OK
    }
}
