package local.openbotwearos

import android.app.RemoteInput
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.wear.input.RemoteInputIntentHelper

private const val VOICE_SCREEN = 1
private const val TYPED_TEXT = "text"

private val speechInput =
    Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)

private fun systemInput(): Intent {
    val intent = RemoteInputIntentHelper.createActionRemoteInputIntent()
    RemoteInputIntentHelper.putRemoteInputsExtra(
        intent,
        listOf(RemoteInput.Builder(TYPED_TEXT).setLabel("Message").build()),
    )
    return intent
}

private fun textFrom(result: Intent): String? =
    result.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        ?: RemoteInput.getResultsFromIntent(result)?.getCharSequence(TYPED_TEXT)?.toString()

/** Uses the older result API because the newer one can't close the voice screen it opened. */
@Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
abstract class DictatingActivity : ComponentActivity() {
    private var onSaid: ((String) -> Unit)? = null

    fun dictate(onSaid: (String) -> Unit) {
        // The watch can report one hold of the side button twice.
        if (this.onSaid != null) return
        this.onSaid = onSaid
        try {
            startActivityForResult(speechInput, VOICE_SCREEN)
        } catch (_: ActivityNotFoundException) {
            startActivityForResult(systemInput(), VOICE_SCREEN)
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val receive = onSaid ?: return
        onSaid = null
        val text = data?.let(::textFrom)?.trim()
        if (!text.isNullOrEmpty()) receive(text)
    }

    override fun onStop() {
        super.onStop()
        // Left open, the voice screen would come back later with its microphone off.
        finishActivity(VOICE_SCREEN)
    }
}

@Composable
fun rememberDictation(onText: (String) -> Unit): () -> Unit {
    val receive by rememberUpdatedState(onText)
    val activity = LocalActivity.current as DictatingActivity
    return remember(activity) { { activity.dictate { receive(it) } } }
}
