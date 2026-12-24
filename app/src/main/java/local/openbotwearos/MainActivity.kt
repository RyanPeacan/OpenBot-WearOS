package local.openbotwearos

import android.net.Uri
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavBackStackEntry
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.navigation.SwipeDismissableNavHost
import androidx.wear.compose.navigation.composable
import androidx.wear.compose.navigation.rememberSwipeDismissableNavController
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow

class MainActivity : DictatingActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { App() }
    }
}

/** A chat to open, and what you said to that bot, if anything. */
class Opening(val bot: String, val said: String? = null)

@Composable
fun App(openings: Flow<Opening> = emptyFlow()) {
    val nav = rememberSwipeDismissableNavController()
    val settings = LocalContext.current.settings
    var buttonBot by remember { mutableStateOf<String?>(null) }
    val chats = remember { mutableMapOf<String, Chat>() }
    var list by remember { mutableStateOf<BotList?>(null) }
    var latestSheet by remember { mutableStateOf<AvatarSheet?>(null) }
    // Must be state: the nav graph keeps the values its lambdas captured when it was first built.
    val sheet by remember { derivedStateOf { latestSheet?.takeIf { it.version == list?.avatars } } }
    var problem by remember { mutableStateOf<String?>(null) }

    PollWhileVisible(every = 10.seconds) {
        try {
            val latest = Bridge.bots()
            list = latest
            problem = null
            if (latest.avatars != null && latest.avatars != latestSheet?.version) {
                latestSheet = Bridge.avatarSheet(latest.avatars)
            }
        } catch (error: BridgeException) {
            problem = error.message
        }
    }

    LifecycleStartEffect(Unit) {
        buttonBot = settings.buttonBot
        onStopOrDispose {}
    }

    LaunchedEffect(Unit) {
        openings.collect { opening ->
            nav.navigate("chat/${opening.bot}") { popUpTo("bots") }
            if (opening.said != null) nav.navigate("review/${opening.bot}/${Uri.encode(opening.said)}")
        }
    }

    fun botFor(entry: NavBackStackEntry): Bot? = list?.bots?.find { it.id == entry.arguments?.getString("bot") }

    MaterialTheme {
        AppScaffold {
            SwipeDismissableNavHost(nav, startDestination = "bots") {
                composable("bots") {
                    BotsScreen(
                        list = list,
                        sheet = sheet,
                        problem = problem,
                        buttonBot = buttonBot,
                        onOpen = { nav.navigate("chat/${it.id}") },
                        onAssignButton = {
                            buttonBot = it.id
                            settings.buttonBot = it.id
                        },
                    )
                }
                composable("chat/{bot}") { entry ->
                    val bot = botFor(entry) ?: return@composable Waiting(problem)
                    ChatScreen(
                        bot = bot,
                        sheet = sheet,
                        online = list?.online == true,
                        chat = chats.getOrPut(bot.id) { Chat(bot.id) },
                        onDictated = { nav.navigate("review/${bot.id}/${Uri.encode(it)}") },
                    )
                }
                composable("review/{bot}/{text}") { entry ->
                    val bot = botFor(entry) ?: return@composable Waiting(problem)
                    ReviewScreen(
                        bot = bot,
                        dictated = entry.arguments?.getString("text").orEmpty(),
                        onSent = { nav.popBackStack() },
                    )
                }
            }
        }
    }
}

@Composable
private fun Waiting(problem: String?) {
    if (problem == null) return Loading()
    Box(Modifier.fillMaxSize().padding(horizontal = 24.dp), Alignment.Center) { Note(problem) }
}

@Composable
fun PollWhileVisible(every: Duration, action: suspend () -> Unit) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle) {
        // Not RESUMED: loading goes on behind the voice screen, so the bot is ready when you stop talking.
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                action()
                delay(every)
            }
        }
    }
}
