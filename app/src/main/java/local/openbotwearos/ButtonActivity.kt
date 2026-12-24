package local.openbotwearos

import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent

/** Holding the side button opens this: the chosen bot's chat, with the voice screen on top. */
class ButtonActivity : DictatingActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Recents repeats the intent of the last hold, and must not turn on the microphone.
        val fromRecents = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if (savedInstanceState == null && !fromRecents) listen()
        setContent { App() }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        listen()
    }

    private fun listen() {
        val bot = settings.buttonBot
        if (bot == null) {
            startActivity(Intent(this, MainActivity::class.java))
            finish()
            return
        }
        openChat(bot)
        dictateTo(bot)
    }
}
