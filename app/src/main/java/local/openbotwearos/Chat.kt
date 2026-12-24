package local.openbotwearos

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

class Chat(private val botId: String) {
    /** Newest first. */
    var messages by mutableStateOf(emptyList<Message>())
        private set

    var loaded by mutableStateOf(false)
        private set

    var working by mutableStateOf(false)
        private set

    var problem by mutableStateOf<String?>(null)
        private set

    var older by mutableStateOf<String?>(null)
        private set

    suspend fun refresh() = reportingProblems {
        val page = Bridge.chat(botId)
        val overlap = messages.indexOfFirst { it.id == page.messages.lastOrNull()?.id }
        if (overlap == -1) {
            messages = page.messages
            older = page.older
        } else {
            messages = (page.messages + messages.drop(overlap + 1)).distinctBy { it.id }
        }
        working = page.working
        loaded = true
    }

    suspend fun loadOlder() = reportingProblems {
        val from = older ?: return@reportingProblems
        val page = Bridge.chat(botId, before = from)
        if (from != older) return@reportingProblems
        messages = (messages + page.messages).distinctBy { it.id }
        older = page.older
    }

    private suspend fun reportingProblems(action: suspend () -> Unit) {
        problem = try {
            action()
            null
        } catch (error: BridgeException) {
            error.message
        }
    }
}
