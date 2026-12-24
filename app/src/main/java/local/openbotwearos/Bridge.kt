package local.openbotwearos

import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.core.graphics.toColorInt
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

data class Bot(
    val id: String,
    val name: String,
    val color: Color,
    val avatar: Int,
    val working: Boolean,
    val canSend: Boolean,
    val preview: String,
    val at: Instant?,
)

data class BotList(val online: Boolean, val avatars: String?, val bots: List<Bot>)

/** Every bot's avatar side by side in square cells; [Bot.avatar] is the cell. */
class AvatarSheet(val version: String, val image: ImageBitmap)

data class Message(val id: String, val mine: Boolean, val text: String, val at: Instant)

data class Page(val messages: List<Message>, val older: String?, val working: Boolean)

private const val UNREACHABLE = "Can't reach your Mac."
private const val UNREADABLE = "This app can't read OpenBot's answer. Look for an update."
private const val NOT_CONNECTED = "Run setup on your Mac to connect this watch."

class BridgeException(override val message: String) : IOException(message)

object Bridge {
    @Volatile
    var connection: Connection? = null

    suspend fun bots(): BotList = read("/bots") { json ->
        BotList(
            online = json.getBoolean("online"),
            avatars = if (json.isNull("avatars")) null else json.getString("avatars"),
            bots = json.getJSONArray("bots").map { bot ->
                Bot(
                    id = bot.getString("id"),
                    name = bot.getString("name"),
                    color = Color(bot.getString("color").toColorInt()),
                    avatar = bot.getInt("avatar"),
                    working = bot.getBoolean("working"),
                    canSend = bot.getBoolean("canSend"),
                    preview = bot.getString("preview"),
                    at = bot.getString("at").takeIf { it.isNotEmpty() }?.let(Instant::parse),
                )
            },
        )
    }

    suspend fun avatarSheet(version: String): AvatarSheet {
        val bytes = fetch("/avatars/$version").second
        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: throw BridgeException(UNREACHABLE)
        return AvatarSheet(version, bitmap.asImageBitmap())
    }

    suspend fun chat(botId: String, before: String? = null): Page {
        val from = if (before == null) "" else "?before=${Uri.encode(before)}"
        return read("/bots/$botId/messages$from") { json ->
            Page(
                messages = json.getJSONArray("messages").map { message ->
                    Message(
                        id = message.getString("id"),
                        mine = message.getBoolean("mine"),
                        text = message.getString("text"),
                        at = Instant.parse(message.getString("at")),
                    )
                },
                older = if (json.isNull("older")) null else json.getString("older"),
                working = json.getBoolean("working"),
            )
        }
    }

    suspend fun send(botId: String, text: String, messageId: String) {
        call("/bots/$botId/messages", JSONObject().put("text", text).put("id", messageId))
    }

    private suspend fun <T> read(path: String, parse: (JSONObject) -> T): T {
        val json = call(path)
        return try {
            parse(json)
        } catch (_: Exception) {
            throw BridgeException(UNREADABLE)
        }
    }

    private suspend fun call(path: String, body: JSONObject? = null): JSONObject {
        val (status, bytes) = fetch(path, body)
        val json = runCatching { JSONObject(bytes.decodeToString()) }.getOrNull() ?: throw BridgeException(UNREACHABLE)
        if (status != 200) throw BridgeException(json.optString("error", "Something went wrong."))
        return json
    }

    private suspend fun fetch(path: String, body: JSONObject? = null): Pair<Int, ByteArray> =
        withContext(Dispatchers.IO) {
            val connection = connection ?: throw BridgeException(NOT_CONNECTED)
            try {
                connection.request(path, body)
            } catch (_: IOException) {
                throw BridgeException(UNREACHABLE)
            }
        }

    private fun Connection.request(path: String, body: JSONObject?): Pair<Int, ByteArray> {
        val http = URL(url + path).openConnection() as HttpURLConnection
        http.connectTimeout = 10_000
        http.readTimeout = 15_000
        http.setRequestProperty("Authorization", "Bearer $key")
        if (body != null) {
            http.doOutput = true
            http.outputStream.use { it.write(body.toString().toByteArray()) }
        }
        val status = http.responseCode
        val stream = http.errorStream ?: http.inputStream
        return status to stream.use { it.readBytes() }
    }

    private fun <T> JSONArray.map(transform: (JSONObject) -> T): List<T> =
        List(length()) { transform(getJSONObject(it)) }
}
