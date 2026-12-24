package local.openbotwearos

import android.text.format.DateUtils
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.painter.BitmapPainter
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.AlertDialog
import androidx.wear.compose.material3.AlertDialogDefaults
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.CircularProgressIndicator
import androidx.wear.compose.material3.Icon
import androidx.wear.compose.material3.ListHeader
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.SurfaceTransformation
import androidx.wear.compose.material3.Text
import androidx.wear.compose.material3.lazy.rememberTransformationSpec
import androidx.wear.compose.material3.lazy.transformedHeight
import java.time.Instant

const val OPENBOT_CLOSED = "OpenBot isn't running on your Mac."

@Composable
fun BotsScreen(
    list: BotList?,
    sheet: AvatarSheet?,
    problem: String?,
    buttonBot: String?,
    onOpen: (Bot) -> Unit,
    onAssignButton: (Bot) -> Unit,
) {
    val state = rememberTransformingLazyColumnState()
    val spec = rememberTransformationSpec()
    val note = problem ?: OPENBOT_CLOSED.takeIf { list?.online == false }
    var asking by remember { mutableStateOf(false) }
    var candidate by remember { mutableStateOf<Bot?>(null) }

    ScreenScaffold(scrollState = state) { padding ->
        TransformingLazyColumn(state = state, contentPadding = padding) {
            item(key = "header") {
                ListHeader(
                    modifier = Modifier.fillMaxWidth().transformedHeight(this, spec),
                    transformation = SurfaceTransformation(spec),
                ) {
                    Text("Bots")
                }
            }
            if (note != null) item(key = "note") { Note(note) }
            items(list?.bots.orEmpty(), key = { it.id }) { bot ->
                Button(
                    onClick = { onOpen(bot) },
                    onLongClick = {
                        if (bot.canSend) {
                            candidate = bot
                            asking = true
                        } else {
                            onOpen(bot)
                        }
                    },
                    onLongClickLabel = "Open with the side button",
                    modifier = Modifier
                        .fillMaxWidth()
                        .transformedHeight(this, spec)
                        .minimumVerticalContentPadding(ButtonDefaults.minimumVerticalListContentPadding),
                    colors = ButtonDefaults.filledTonalButtonColors(),
                    transformation = SurfaceTransformation(spec),
                    icon = { Avatar(bot, sheet, size = 36.dp) },
                    secondaryLabel = { Text(bot.summary(), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    label = {
                        Text(
                            bot.name,
                            modifier = Modifier.weight(1f, fill = false),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (bot.id == buttonBot) {
                            Icon(
                                painterResource(R.drawable.ic_mic),
                                contentDescription = "Opens with the side button",
                                modifier = Modifier.padding(start = 4.dp).size(16.dp).align(Alignment.CenterVertically),
                            )
                        }
                    },
                )
            }
            if (!list?.bots.isNullOrEmpty()) {
                item(key = "hint") {
                    Note("Touch and hold a bot to open it with the side button.", Modifier.padding(horizontal = 20.dp))
                }
            }
        }
        if (list == null && problem == null) Loading()
    }
    AlertDialog(
        visible = asking,
        onDismissRequest = { asking = false },
        confirmButton = {
            AlertDialogDefaults.ConfirmButton(
                onClick = {
                    candidate?.let(onAssignButton)
                    asking = false
                },
            )
        },
        title = { Text("Open ${candidate?.name} with the side button?", textAlign = TextAlign.Center) },
    )
}

private fun Bot.summary(): String = when {
    working -> "Working…"
    at == null -> "No messages yet"
    else -> "${at.shortAge()} · $preview"
}

private fun Instant.shortAge(): String {
    val age = System.currentTimeMillis() - toEpochMilli()
    return when {
        age < DateUtils.MINUTE_IN_MILLIS -> "now"
        age < DateUtils.HOUR_IN_MILLIS -> "${age / DateUtils.MINUTE_IN_MILLIS}m"
        age < DateUtils.DAY_IN_MILLIS -> "${age / DateUtils.HOUR_IN_MILLIS}h"
        else -> "${age / DateUtils.DAY_IN_MILLIS}d"
    }
}

fun Color.readableContent(): Color = if (luminance() > 0.35f) Color.Black else Color.White

@Composable
fun Avatar(bot: Bot, sheet: AvatarSheet?, size: Dp) {
    if (sheet == null) {
        InitialAvatar(bot, size)
        return
    }
    val cell = sheet.image.height
    val painter = remember(sheet, bot.avatar) {
        BitmapPainter(sheet.image, IntOffset(bot.avatar * cell, 0), IntSize(cell, cell))
    }
    Image(painter, contentDescription = null, modifier = Modifier.size(size))
}

@Composable
private fun InitialAvatar(bot: Bot, size: Dp) {
    Box(Modifier.size(size).background(bot.color, CircleShape), contentAlignment = Alignment.Center) {
        Text(
            bot.name.take(1).uppercase(),
            color = bot.color.readableContent(),
            fontSize = with(LocalDensity.current) { (size * 0.45f).toSp() },
            fontWeight = FontWeight.Bold,
        )
    }
}

@Composable
fun Note(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier = modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        style = MaterialTheme.typography.bodySmall,
        textAlign = TextAlign.Center,
    )
}

@Composable
fun Loading() {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
}
