package local.openbotwearos

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit

private const val BUTTON_BOT = "button_bot"
private const val URL = "url"
private const val KEY = "key"

/** Where the service on your Mac answers, and the key it asks for. */
class Connection(val url: String, val key: String)

val Context.settings: SharedPreferences
    get() = getSharedPreferences("settings", Context.MODE_PRIVATE)

/** The ID of the bot that the side button opens. */
var SharedPreferences.buttonBot: String?
    get() = getString(BUTTON_BOT, null)
    set(id) = edit { putString(BUTTON_BOT, id) }

var SharedPreferences.connection: Connection?
    get() {
        val url = getString(URL, null) ?: return null
        val key = getString(KEY, null) ?: return null
        return Connection(url, key)
    }
    set(connection) = edit {
        putString(URL, connection?.url)
        putString(KEY, connection?.key)
    }
