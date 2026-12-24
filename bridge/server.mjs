import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createAvatarSheets } from "./avatar-sheets.mjs";
import { avatarHeadColor } from "./avatars/colors.bundle.mjs";
import { plainText } from "./plain-text.mjs";

export const PORT = 28440;
const PAGE_SIZE = 30;
const MAX_BODY_LENGTH = 16_384;
const UNKNOWN_COLOR = "#808080";
const WORKFLOW_BUILDER = "openbot-workflow-builder";

// The same key OpenBot sorts a chat by; created_at alone puts steered replies in the wrong place.
const ORDER_KEY = ["group_start", "group_first", "group_id", "turn_rank", "created_at", "ordinal", "message_id"];
const ORDER = ORDER_KEY.join(", ");

const MESSAGES = `
  SELECT message_id AS id, author, created_at AS at, message_json AS json
  FROM projection_thread_messages
  WHERE thread_id = :thread
    AND (
      (author = 'user' AND item_type IS NULL)
      OR (author = 'assistant' AND COALESCE(item_type, '') IN
        ('', 'agentMessage', 'final_answer', 'question_prompt', 'routine_reported_answer', 'agent_attachment'))
    )
    AND (:before IS NULL OR (${ORDER}) < (
      SELECT ${ORDER} FROM projection_thread_messages WHERE thread_id = :thread AND message_id = :before
    ))
  ORDER BY ${ORDER_KEY.map((column) => `${column} DESC`).join(", ")}
  LIMIT :limit`;

const sha256 = (value) => createHash("sha256").update(value).digest();

function toMessage({ id, author, at, json }) {
  const { text, attachments } = JSON.parse(json);
  const files = (attachments ?? []).map((file) => `📎 ${file.name}`);
  return { id, mine: author === "user", at, text: [plainText(text ?? ""), ...files].filter(Boolean).join("\n") };
}

async function readJson(request) {
  request.setEncoding("utf8");
  let body = "";
  for await (const chunk of request) {
    // Reads on past the limit, because stopping early would cut the connection before the answer.
    if (body.length <= MAX_BODY_LENGTH) body += chunk;
  }
  try {
    return body.length <= MAX_BODY_LENGTH ? JSON.parse(body) : null;
  } catch {
    return null;
  }
}

export function createBridge({ dataDir, key, avatars }) {
  const db = new DatabaseSync(join(dataDir, "openbot.db"), { readOnly: true, timeout: 2_000 });
  const allAgents = db.prepare("SELECT agent_id AS id, thread_id AS thread, agent_json AS json FROM projection_agents");
  const oneAgent = db.prepare("SELECT thread_id AS thread FROM projection_agents WHERE agent_id = ?");
  const activeTurn = db.prepare("SELECT 1 FROM projection_threads WHERE thread_id = ? AND active_turn_id IS NOT NULL");
  const messages = db.prepare(MESSAGES);
  const expected = sha256(`Bearer ${key}`);

  const isWorking = (thread) => activeTurn.get(thread) !== undefined;

  async function callOpenBot(path, body) {
    // OpenBot picks a new port and token each time it starts.
    const [url, secret] = await Promise.all(
      ["url", "token"].map((name) => readFile(join(dataDir, "automation", name), "utf8")),
    );
    const response = await fetch(`${url.trim()}/v1/agents${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${secret.trim()}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, body: await response.json() };
  }

  async function listBots() {
    const reply = await callOpenBot("").catch(() => null);
    const online = reply?.status === 200;
    const sendable = new Set(online ? reply.body.map((agent) => agent.id) : []);
    const agents = allAgents
      .all()
      .filter(({ id }) => id !== WORKFLOW_BUILDER)
      .map(({ json, ...agent }) => {
        const { name, avatarSeed: seed, avatarHue: hue = null, avatarColor: color = null } = JSON.parse(json);
        return { ...agent, name, look: { seed, hue, color } };
      });
    const bots = agents
      .map(({ id, thread, name, look }, index) => {
        const last = messages.all({ thread, before: null, limit: 1 }).map(toMessage)[0];
        return {
          id,
          name,
          // A newer OpenBot can have hues that the bundled avatar code doesn't know.
          color: avatarHeadColor(look.seed, look.hue, look.color) ?? UNKNOWN_COLOR,
          avatar: index,
          working: isWorking(thread),
          canSend: sendable.has(id),
          preview: last?.text.replace(/\s+/g, " ").slice(0, 120) ?? "",
          at: last?.at ?? "",
        };
      })
      .sort((a, b) => b.at.localeCompare(a.at));
    return { online, avatars: avatars.versionFor(agents.map((agent) => agent.look)), bots };
  }

  function readChat(thread, before) {
    const rows = messages.all({ thread, before, limit: PAGE_SIZE + 1 });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      messages: page.map(toMessage).filter((message) => message.text),
      older: rows.length > PAGE_SIZE ? page.at(-1).id : null,
      working: isWorking(thread),
    };
  }

  async function sendMessage(botId, message) {
    const { text, id } = message ?? {};
    if (typeof text !== "string" || !text.trim() || typeof id !== "string") {
      return [400, { error: "That message is empty or too long." }];
    }
    const sent = await callOpenBot(`/${encodeURIComponent(botId)}/messages`, { text, clientMessageId: id }).catch(
      () => null,
    );
    if (!sent) return [503, { error: "OpenBot isn't running on your Mac." }];
    if (sent.status !== 202) return [sent.status, { error: sent.body.error }];
    return [200, { ok: true }];
  }

  async function handle(request) {
    if (!timingSafeEqual(sha256(request.headers.authorization ?? ""), expected)) {
      return [401, { error: "This watch isn't connected anymore. Run setup on your Mac again." }];
    }
    const url = new URL(request.url, "http://bridge");
    if (url.pathname === "/bots" && request.method === "GET") return [200, await listBots()];

    const version = /^\/avatars\/([0-9a-f]{16})$/.exec(url.pathname)?.[1];
    const sheet = version && (await avatars.read(version));
    if (sheet) return [200, sheet];

    const botId = /^\/bots\/([\w-]+)\/messages$/.exec(url.pathname)?.[1];
    const bot = botId && oneAgent.get(botId);
    if (!bot) return [404, { error: "Not found." }];
    if (request.method === "GET") return [200, readChat(bot.thread, url.searchParams.get("before"))];
    if (request.method === "POST") return sendMessage(botId, await readJson(request));
    return [405, { error: "Method not allowed" }];
  }

  const server = createServer(async (request, response) => {
    const [status, body] = await handle(request).catch((error) => {
      console.error(error.message);
      return [500, { error: "The service on your Mac hit an error." }];
    });
    const isImage = Buffer.isBuffer(body);
    const payload = isImage ? body : JSON.stringify(body);
    const etag = `"${sha256(payload).toString("base64url")}"`;
    const unchanged = status === 200 && request.headers["if-none-match"] === etag;
    response.writeHead(unchanged ? 304 : status, {
      "Content-Type": isImage ? "image/png" : "application/json",
      "Cache-Control": "private, no-cache",
      ETag: etag,
    });
    response.end(unchanged ? undefined : payload);
  });
  server.on("close", () => db.close());
  return server;
}

if (import.meta.main) {
  const support = join(homedir(), "Library/Application Support");
  const key = await readFile(join(support, "openbot-wearos/key"), "utf8");
  const avatars = createAvatarSheets(join(support, "openbot-wearos/avatar-sheets"));
  createBridge({ dataDir: join(support, "OpenBot"), key, avatars }).listen(PORT, "127.0.0.1");
}
