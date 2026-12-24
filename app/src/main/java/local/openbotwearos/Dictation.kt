package local.openbotwearos

import android.app.ActivityManager
import android.app.RemoteInput
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.speech.RecognizerIntent
import androidx.activity.ComponentActivity
import androidx.wear.input.RemoteInputIntentHelper
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.receiveAsFlow

private const val VOICE_SCREEN = 1
private const val LISTENING_FOR = "listening_for"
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

/** A chat to open, and what you said to that bot, if anything. */
class Opening(val bot: String, val said: String? = null)

/** Uses the older result API because the newer one can't close the voice screen it opened. */
@Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
abstract class DictatingActivity : ComponentActivity() {
    private val requests = Channel<Opening>(Channel.UNLIMITED)
    private var listeningFor: String? = null

    val openings: Flow<Opening> = requests.receiveAsFlow()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        listeningFor = savedInstanceState?.getString(LISTENING_FOR)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(LISTENING_FOR, listeningFor)
    }

    fun openChat(bot: String) {
        requests.trySend(Opening(bot))
    }

    fun dictateTo(bot: String) {
        // The watch can report one hold of the side button twice.
        if (listeningFor != null) return
        try {
            startActivityForResult(speechInput, VOICE_SCREEN)
        } catch (_: ActivityNotFoundException) {
            startActivityForResult(systemInput(), VOICE_SCREEN)
        }
        listeningFor = bot
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val bot = listeningFor ?: return
        listeningFor = null
        val text = data?.let(::textFrom)?.trim()
        if (!text.isNullOrEmpty()) requests.trySend(Opening(bot, text))
    }

    override fun onStop() {
        super.onStop()
        // Left open in the background, the voice screen would come back with its microphone off.
        // But some voice screens cover the whole app, which stops it too.
        if (!isOnScreen()) finishActivity(VOICE_SCREEN)
    }

    private fun isOnScreen(): Boolean =
        getSystemService(ActivityManager::class.java).appTasks
            .mapNotNull { it.taskInfo }
            .any { it.taskId == taskId && it.isVisible }
}
