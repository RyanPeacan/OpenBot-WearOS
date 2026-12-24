package local.openbotwearos

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.compose.LocalActivity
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

class MainActivity : DictatingActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) openLink(intent)
        setContent { App() }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openLink(intent)
    }

    /** Opens the chat in a link like openbot-wearos://chat/<bot ID>. */
    private fun openLink(intent: Intent) {
        intent.data?.lastPathSegment?.let(::openChat)
    }
}

@Composable
fun App() {
    val activity = LocalActivity.current as DictatingActivity
    val nav = rememberSwipeDismissableNavController()
    val settings = activity.settings
    var buttonBot by remember { mutableStateOf<String?>(null) }
    val chats = remember { mutableMapOf<String, Chat>() }
    var list by remember { mutableStateOf<BotList?>(null) }
    var latestSheet by remember { mutableStateOf<AvatarSheet?>(null) }
    // Must be state: the nav graph keeps the values its lambdas captured when it was first built.
    val sheet by remember { derivedStateOf { latestSheet?.takeIf { it.version == list?.avatars } } }
    var problem by remember { mutableStateOf<String?>(null) }

    PollWhileVisible(every = 10.seconds) {
        problem = try {
            list = Bridge.bots()
            null
        } catch (error: BridgeException) {
            error.message
        }
        val version = list?.avatars
        if (version != null && version != latestSheet?.version) {
            try {
                latestSheet = Bridge.avatarSheet(version)
            } catch (_: BridgeException) {
                // Letters stand in for the avatars until a later try works.
            }
        }
    }

    LifecycleStartEffect(Unit) {
        buttonBot = settings.buttonBot
        onStopOrDispose {}
    }

    LaunchedEffect(Unit) {
        activity.openings.collect { opening ->
            nav.navigate("chat/${Uri.encode(opening.bot)}") { popUpTo("bots") }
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
                    val bot = botFor(entry) ?: return@composable NoBot(list, problem)
                    ChatScreen(
                        bot = bot,
                        sheet = sheet,
                        online = list?.online == true,
                        chat = chats.getOrPut(bot.id) { Chat(bot.id) },
                        onDictate = { activity.dictateTo(bot.id) },
                    )
                }
                composable("review/{bot}/{text}") { entry ->
                    val bot = botFor(entry) ?: return@composable NoBot(list, problem)
                    ReviewScreen(
                        bot = bot,
                        text = entry.arguments?.getString("text").orEmpty(),
                        onDictate = { activity.dictateTo(bot.id) },
                        onSent = { nav.popBackStack() },
                    )
                }
            }
        }
    }
}

@Composable
private fun NoBot(list: BotList?, problem: String?) {
    val reason = problem ?: "This bot isn't in OpenBot anymore.".takeIf { list != null }
    if (reason == null) return Loading()
    Box(Modifier.fillMaxSize().padding(horizontal = 24.dp), Alignment.Center) { Note(reason) }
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
