package local.openbotwearos

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.ButtonColors
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.EdgeButton
import androidx.wear.compose.material3.EdgeButtonSize
import androidx.wear.compose.material3.Icon
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import androidx.wear.compose.material3.TimeText
import androidx.wear.compose.material3.curvedText
import androidx.wear.compose.material3.timeTextCurvedText
import androidx.wear.compose.material3.timeTextSeparator
import java.time.Instant
import kotlin.time.Duration.Companion.seconds

private val edgeFade = Brush.verticalGradient(
    0f to Color.Black,
    0.13f to Color.Black,
    0.24f to Color.Transparent,
    0.85f to Color.Transparent,
    1f to Color.Black,
)

@Composable
fun ChatScreen(bot: Bot, sheet: AvatarSheet?, online: Boolean, chat: Chat, onDictated: (String) -> Unit) {
    val state = rememberTransformingLazyColumnState()
    val dictate = rememberDictation(onDictated)
    val newest = chat.messages.firstOrNull()
    val notes = listOfNotNull(
        chat.problem,
        when {
            !online -> OPENBOT_CLOSED
            !bot.canSend -> "To message ${bot.name}, turn on Local scripts for it in OpenBot."
            else -> null
        },
        "Working…".takeIf { chat.working },
        "No messages yet.".takeIf { chat.loaded && chat.messages.isEmpty() },
    )
    var lastSeen by remember { mutableStateOf(newest?.id) }
    var atBottom by remember { mutableStateOf(true) }

    PollWhileVisible(every = 3.seconds) { chat.refresh() }
    LaunchedEffect(state.isScrollInProgress) {
        // canScrollBackward is unreliable here: a restored list sits a pixel or two off the end.
        if (!state.isScrollInProgress) atBottom = (state.layoutInfo.visibleItems.firstOrNull()?.index ?: 0) == 0
    }
    LaunchedEffect(newest?.id) {
        val isNew = lastSeen != null && newest?.id != lastSeen
        lastSeen = newest?.id
        if (isNew && atBottom) state.animateScrollToItem(notes.size + newest!!.paragraphs().lastIndex)
    }
    LaunchedEffect(chat.working) {
        if (chat.working && atBottom) state.animateScrollToItem(0)
    }
    LaunchedEffect(chat) {
        snapshotFlow { state.layoutInfo.visibleItems.lastOrNull()?.index to state.layoutInfo.totalItemsCount }
            .collect { (last, total) -> if (last == total - 1) chat.loadOlder() }
    }

    ScreenScaffold(
        scrollState = state,
        timeText = { BotTimeText(bot) },
        edgeButton = {
            EdgeButton(
                onClick = dictate,
                buttonSize = EdgeButtonSize.Medium,
                enabled = bot.canSend,
                colors = bot.buttonColors(),
            ) {
                Icon(painterResource(R.drawable.ic_mic), contentDescription = "Dictate a message")
            }
        },
    ) { padding ->
        TransformingLazyColumn(
            modifier = Modifier.drawWithContent {
                drawContent()
                drawRect(edgeFade)
            },
            state = state,
            contentPadding = padding,
            reverseLayout = true,
        ) {
            items(notes, key = { it }) { Note(it) }
            chat.messages.forEach { message ->
                if (message.mine) {
                    item(key = message.id) { MyMessage(message, bot) }
                } else {
                    val paragraphs = message.paragraphs()
                    items(paragraphs.size, key = { "${message.id}-${paragraphs.lastIndex - it}" }) {
                        val index = paragraphs.lastIndex - it
                        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
                            if (index == 0) BotHeading(bot, sheet, message.at)
                            Text(paragraphs[index], style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        }
        if (!chat.loaded && chat.problem == null) Loading()
    }
}

private fun Message.paragraphs(): List<String> = if (mine) listOf(text) else text.split("\n\n")

@Composable
fun BotTimeText(bot: Bot) {
    val limit = (14 / LocalDensity.current.fontScale).toInt()
    val name = if (bot.name.length > limit) bot.name.take(limit - 2).trimEnd() + "…" else bot.name
    TimeText { time ->
        curvedText(name)
        timeTextSeparator()
        timeTextCurvedText(time)
    }
}

@Composable
private fun Bot.buttonColors(): ButtonColors =
    ButtonDefaults.buttonColors(containerColor = color, contentColor = color.readableContent())

@Composable
private fun MyMessage(message: Message, bot: Bot) {
    Box(Modifier.fillMaxWidth().padding(start = 20.dp, top = 8.dp), contentAlignment = Alignment.CenterEnd) {
        Text(
            message.text,
            modifier = Modifier
                .background(bot.color, RoundedCornerShape(16.dp))
                .padding(horizontal = 12.dp, vertical = 8.dp),
            color = bot.color.readableContent(),
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

@Composable
private fun BotHeading(bot: Bot, sheet: AvatarSheet?, at: Instant) {
    Row(
        modifier = Modifier.padding(top = 10.dp, bottom = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Avatar(bot, sheet, size = 24.dp)
        Text(
            at.label(),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodyExtraSmall,
        )
    }
}

@Composable
private fun Instant.label(): String {
    val time = toEpochMilli()
    val day = if (DateUtils.isToday(time)) 0 else DateUtils.FORMAT_SHOW_WEEKDAY or DateUtils.FORMAT_SHOW_DATE
    return DateUtils.formatDateTime(
        LocalContext.current,
        time,
        DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_ABBREV_ALL or day,
    )
}
