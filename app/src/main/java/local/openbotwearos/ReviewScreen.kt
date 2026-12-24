package local.openbotwearos

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.FilledIconButton
import androidx.wear.compose.material3.FilledTonalIconButton
import androidx.wear.compose.material3.Icon
import androidx.wear.compose.material3.IconButtonDefaults
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import java.util.UUID
import kotlinx.coroutines.launch

@Composable
fun ReviewScreen(bot: Bot, dictated: String, onSent: () -> Unit) {
    val state = rememberTransformingLazyColumnState()
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    var text by rememberSaveable { mutableStateOf(dictated) }
    // OpenBot drops repeats of an ID, so a retry after a lost reply can't send the message twice.
    var messageId by rememberSaveable { mutableStateOf(UUID.randomUUID().toString()) }
    var sending by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }

    val dictateAgain = rememberDictation {
        text = it
        messageId = UUID.randomUUID().toString()
    }

    fun send() {
        sending = true
        problem = null
        scope.launch {
            try {
                Bridge.send(bot.id, text, messageId)
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onSent()
            } catch (error: BridgeException) {
                problem = error.message
                haptics.performHapticFeedback(HapticFeedbackType.Reject)
            }
            sending = false
        }
    }

    ScreenScaffold(scrollState = state, timeText = { BotTimeText(bot) }) { padding ->
        TransformingLazyColumn(
            state = state,
            contentPadding = padding,
            verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
        ) {
            item(key = "text") {
                Text(
                    text,
                    modifier = Modifier.fillMaxWidth().padding(start = 12.dp, top = 8.dp, end = 12.dp),
                    style = MaterialTheme.typography.bodyLarge,
                    textAlign = TextAlign.Center,
                )
            }
            problem?.let { item(key = "problem") { Note(it) } }
            item(key = "actions") {
                Row(Modifier.padding(top = 4.dp), Arrangement.spacedBy(8.dp)) {
                    FilledTonalIconButton(
                        onClick = dictateAgain,
                        modifier = Modifier.size(IconButtonDefaults.LargeButtonSize),
                        enabled = !sending,
                    ) {
                        Icon(painterResource(R.drawable.ic_mic), contentDescription = "Say it again")
                    }
                    FilledIconButton(
                        onClick = ::send,
                        modifier = Modifier.size(IconButtonDefaults.LargeButtonSize),
                        enabled = !sending,
                        colors = IconButtonDefaults.filledIconButtonColors(bot.color, bot.color.readableContent()),
                    ) {
                        Icon(painterResource(R.drawable.ic_send), contentDescription = "Send")
                    }
                }
            }
        }
    }
}
