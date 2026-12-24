import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request as sendRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { plainText } from "./plain-text.mjs";
import { createBridge } from "./server.mjs";

let dataDir, db, bridge, base, openbot, received, openbotAgents, openbotReply, drawnLooks;

const avatars = {
  versionFor(looks) {
    drawnLooks = looks;
    return "0123456789abcdef";
  },
  read: async (version) => (version === "0123456789abcdef" ? Buffer.from("png") : null),
};

const listen = (server) =>
  new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));

const get = async (path, key = "secret") => {
  const response = await fetch(base + path, { headers: { Authorization: `Bearer ${key}` } });
  return { status: response.status, body: await response.json() };
};

const post = async (path, body) => {
  const response = await fetch(base + path, {
    method: "POST",
    headers: { Authorization: "Bearer secret" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};

function addBot(id, { name = id, activeTurn = null, avatarSeed = id, ...look } = {}) {
  const json = JSON.stringify({ name, avatarSeed, ...look });
  db.prepare("INSERT INTO projection_agents VALUES (?, ?, ?)").run(id, `thread-${id}`, json);
  db.prepare("INSERT INTO projection_threads VALUES (?, ?)").run(`thread-${id}`, activeTurn);
}

function addMessage(bot, number, { author = "assistant", type = null, text = `message ${number}`, attachments } = {}) {
  const id = `${bot}-${String(number).padStart(3, "0")}`;
  const at = new Date(Date.UTC(2026, 0, 1, 0, number)).toISOString();
  db.prepare("INSERT INTO projection_thread_messages VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    `thread-${bot}`, id, author, type, at, 0, JSON.stringify({ text, attachments }), at, 0, id, 0,
  );
}

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "openbot-wearos-"));
  db = new DatabaseSync(join(dataDir, "openbot.db"));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE projection_agents (agent_id, thread_id, agent_json);
    CREATE TABLE projection_threads (thread_id, active_turn_id);
    CREATE TABLE projection_thread_messages (thread_id, message_id, author, item_type, created_at, ordinal,
      message_json, group_start, group_first, group_id, turn_rank);
  `);
  received = [];
  openbotAgents = [200, [{ id: "ada" }]];
  openbotReply = [202, { messageId: "m" }];
  openbot = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    received.push({ path: request.url, auth: request.headers.authorization, body: body && JSON.parse(body) });
    const [status, reply] = request.method === "GET" ? openbotAgents : openbotReply;
    response.writeHead(status).end(JSON.stringify(reply));
  });
  mkdirSync(join(dataDir, "automation"));
  writeFileSync(join(dataDir, "automation/url"), `${await listen(openbot)}\n`);
  writeFileSync(join(dataDir, "automation/token"), "local\n");
  bridge = createBridge({ dataDir, key: "secret", avatars });
  base = await listen(bridge);
});

afterEach(async () => {
  await Promise.all([bridge, openbot].map((server) => new Promise((resolve) => server.close(resolve))));
  db.close();
  rmSync(dataDir, { recursive: true });
});

test("refuses a wrong or missing key", async () => {
  assert.equal((await get("/bots", "nope")).status, 401);
  assert.equal((await fetch(`${base}/bots`)).status, 401);
});

test("lists bots by latest message, without the workflow builder", async () => {
  addBot("ada", { name: "Ada" });
  addBot("bob", { name: "Bob", activeTurn: "turn" });
  addBot("openbot-workflow-builder");
  addMessage("ada", 1);
  addMessage("bob", 2, { text: "**Done**\n\nAll good" });

  const { body } = await get("/bots");

  assert.equal(body.online, true);
  assert.deepEqual(
    body.bots.map(({ name, working, canSend, preview }) => ({ name, working, canSend, preview })),
    [
      { name: "Bob", working: true, canSend: false, preview: "Done All good" },
      { name: "Ada", working: false, canSend: true, preview: "message 1" },
    ],
  );
});

test("still lists bots when OpenBot is closed", async () => {
  addBot("ada");
  rmSync(join(dataDir, "automation"), { recursive: true });

  const { body } = await get("/bots");

  assert.equal(body.online, false);
  assert.equal(body.bots.length, 1);
});

test("treats an error from OpenBot like a closed OpenBot", async () => {
  addBot("ada");
  openbotAgents = [401, { error: "Wrong token" }];

  const { status, body } = await get("/bots");

  assert.equal(status, 200);
  assert.deepEqual([body.online, body.bots[0].canSend], [false, false]);
});

test("gives a bot a color even if its hue is unknown", async () => {
  addBot("ada", { avatarHue: 45 });

  assert.match((await get("/bots")).body.bots[0].color, /^#[0-9a-f]{6}$/i);
});

test("points each bot at its avatar in the sheet", async () => {
  addBot("ada", { avatarSeed: "a", avatarHue: 30 });
  addBot("bob", { avatarSeed: "b", avatarColor: "#38bdf8" });
  addMessage("bob", 1);

  const { body } = await get("/bots");

  assert.deepEqual(
    body.bots.map(({ id, color, avatar }) => [id, color, drawnLooks[avatar]]),
    [
      ["bob", "#38bdf8", { seed: "b", hue: null, color: "#38bdf8" }],
      ["ada", "#f08a24", { seed: "a", hue: 30, color: null }],
    ],
  );
  const headers = { Authorization: "Bearer secret" };
  const sheet = await fetch(`${base}/avatars/${body.avatars}`, { headers });
  assert.equal(sheet.headers.get("content-type"), "image/png");
  assert.equal(await sheet.text(), "png");
  assert.equal((await fetch(`${base}/avatars/ffffffffffffffff`, { headers })).status, 404);
});

test("pages back through a whole chat with no gaps or repeats", async () => {
  addBot("ada");
  for (let number = 1; number <= 70; number += 1) addMessage("ada", number);

  const seen = [];
  let before = "";
  do {
    const { body } = await get(`/bots/ada/messages${before && `?before=${before}`}`);
    seen.push(...body.messages.map((message) => message.text));
    before = body.older;
  } while (before);

  assert.deepEqual(seen, Array.from({ length: 70 }, (_, index) => `message ${70 - index}`));
});

test("shows only what the user and the bot said", async () => {
  addBot("ada");
  addMessage("ada", 1, { author: "user", text: "hi" });
  addMessage("ada", 2, { type: "commentary" });
  addMessage("ada", 3, { author: "user", type: "routine" });
  addMessage("ada", 4, { author: "system", type: "memory-changes" });
  addMessage("ada", 5, { type: "final_answer", text: "hello" });
  addMessage("ada", 6, { type: "agent_attachment", text: "", attachments: [{ name: "report.pdf" }] });
  addMessage("ada", 7, { text: "done", attachments: null });

  const { body } = await get("/bots/ada/messages");

  assert.deepEqual(
    body.messages.map(({ mine, text }) => [mine, text]),
    [
      [false, "done"],
      [false, "📎 report.pdf"],
      [false, "hello"],
      [true, "hi"],
    ],
  );
});

test("answers 304 until the chat changes", async () => {
  addBot("ada");
  addMessage("ada", 1);
  const headers = { Authorization: "Bearer secret" };
  const first = await fetch(`${base}/bots/ada/messages`, { headers });
  await first.json();
  headers["If-None-Match"] = first.headers.get("etag");

  assert.equal((await fetch(`${base}/bots/ada/messages`, { headers })).status, 304);
  addMessage("ada", 2);
  assert.equal((await fetch(`${base}/bots/ada/messages`, { headers })).status, 200);
});

test("sends a message through OpenBot", async () => {
  addBot("ada");

  const { status } = await post("/bots/ada/messages", { text: "ship it", id: "abc" });

  assert.equal(status, 200);
  assert.deepEqual(received, [
    { path: "/v1/agents/ada/messages", auth: "Bearer local", body: { text: "ship it", clientMessageId: "abc" } },
  ]);
});

test("passes on OpenBot's reason when it refuses a message", async () => {
  addBot("ada");
  openbotReply = [429, { error: "Too many messages" }];

  assert.deepEqual(await post("/bots/ada/messages", { text: "hi", id: "abc" }), {
    status: 429,
    body: { error: "Too many messages" },
  });
});

test("keeps an emoji whole when it arrives in two pieces", async () => {
  addBot("ada");
  const body = Buffer.from(JSON.stringify({ text: "hi 🚀", id: "abc" }));
  const middle = body.indexOf(Buffer.from("🚀")) + 2;

  await new Promise((resolve, reject) => {
    const options = { method: "POST", headers: { Authorization: "Bearer secret" } };
    const sending = sendRequest(`${base}/bots/ada/messages`, options, (response) => response.resume().on("end", resolve));
    sending.on("error", reject).write(body.subarray(0, middle));
    setTimeout(() => sending.end(body.subarray(middle)), 50);
  });

  assert.equal(received[0].body.text, "hi 🚀");
});

test("rejects a message it can't use and an unknown bot", async () => {
  addBot("ada");
  assert.equal((await post("/bots/ada/messages", { text: "  ", id: "abc" })).status, 400);
  assert.equal((await post("/bots/ada/messages", null)).status, 400);
  assert.equal((await post("/bots/ada/messages", { text: "x".repeat(300_000), id: "abc" })).status, 400);
  assert.equal((await post("/bots/eve/messages", { text: "hi", id: "abc" })).status, 404);
  assert.equal(received.length, 0);
});

test("turns Markdown into readable text", () => {
  const markdown = [
    "## Plan",
    "",
    "- **Ship** the `api`",
    "* see [the docs](https://example.com/a_(b))",
    "",
    "| Name | Cost |",
    "| --- | ---: |",
    "| Ada | *5* |",
    "",
    "```js",
    "# a * b * c",
    "- **kwargs",
    "```",
    "snake_case stays, 2 * 3 stays",
  ].join("\n");

  assert.equal(
    plainText(markdown),
    [
      "Plan",
      "",
      "• Ship the api",
      "• see the docs",
      "",
      "Name · Cost",
      "Ada · 5",
      "",
      "# a * b * c",
      "- **kwargs",
      "snake_case stays, 2 * 3 stays",
    ].join("\n"),
  );
});
