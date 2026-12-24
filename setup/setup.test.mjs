import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { choosePort } from "./address.mjs";
import { readyDevices, serviceAddress, setUpWatch } from "./watch.mjs";

const HOST = "mac.example.ts.net";
const serving = (port, handlers, isPublic) => ({
  TCP: { [port]: { HTTPS: true } },
  Web: { [`${HOST}:${port}`]: { Handlers: handlers } },
  AllowFunnel: isPublic ? { [`${HOST}:${port}`]: true } : undefined,
});
const ours = { Proxy: "http://127.0.0.1:28440" };

test("uses the standard port when nothing is served yet", () => {
  assert.deepEqual(choosePort({}, HOST), { port: 443, isPublic: false });
});

test("finds the port it already uses", () => {
  assert.deepEqual(choosePort(serving(8443, { "/": ours }, true), HOST), { port: 8443, isPublic: true });
  assert.deepEqual(choosePort(serving(443, { "/": ours }, false), HOST), { port: 443, isPublic: false });
});

test("never opens a port that serves something else", () => {
  assert.equal(choosePort(serving(443, { "/": { Proxy: "http://127.0.0.1:3000" } }), HOST).port, 8443);
  assert.equal(choosePort(serving(443, { "/": ours, "/private": { Path: "/tmp" } }), HOST).port, 8443);
  assert.equal(choosePort(serving(443, { "/bots": ours }), HOST).port, 8443);
  assert.equal(choosePort({ Foreground: { session: serving(443, { "/": { Proxy: "http://127.0.0.1:3000" } }) } }, HOST).port, 8443);
  assert.equal(choosePort({ TCP: { 443: {}, 8443: {}, 10000: {} } }, HOST).port, undefined);
});

test("reads the watch's address and state from adb", () => {
  const services = `List of discovered mdns services
adb-SERIAL-abc\t_adb-tls-connect._tcp\t192.0.2.7:36487
adb-SERIAL-abc\t_adb-tls-pairing._tcp\t192.0.2.7:33627`;
  assert.equal(serviceAddress(services, "_adb-tls-pairing"), "192.0.2.7:33627");
  assert.equal(serviceAddress("List of discovered mdns services\n", "_adb-tls-pairing"), undefined);

  const devices = "List of devices attached\nadb-1._adb-tls-connect._tcp\tdevice\nabc\tunauthorized\nxyz\toffline\n\n";
  assert.deepEqual(readyDevices(devices), ["adb-1._adb-tls-connect._tcp"]);
});

// Acts like adb for the devices in the file "connected". Each test adds what is special about it.
function fakeAdb(t, special = "") {
  const folder = mkdtempSync(join(tmpdir(), "openbot-wearos-"));
  const { PATH, ANDROID_SERIAL } = process.env;
  t.after(() => {
    process.env.PATH = PATH;
    if (ANDROID_SERIAL) process.env.ANDROID_SERIAL = ANDROID_SERIAL;
    else delete process.env.ANDROID_SERIAL;
    rmSync(folder, { recursive: true });
  });
  delete process.env.ANDROID_SERIAL;
  process.env.PATH = `${folder}:${PATH}`;
  const script = `#!/bin/sh
cd "$(dirname "$0")"
echo "$*" >> commands
case "$*" in
  ${special}
  devices) echo "List of devices attached"; [ ! -e connected ] || sed 's/$/\\tdevice/' connected ;;
  "mdns services") printf 'adb-x\\t_adb-tls-pairing._tcp\\t192.0.2.7:33627\\n' ;;
  "pair 192.0.2.7:33627 123456") echo watch-1 > connected; echo "Successfully paired to 192.0.2.7:33627" ;;
  "-s phone"*characteristics*) echo "nosdcard" ;;
  *characteristics*) echo "nosdcard,watch" ;;
  *"am broadcast"*) cat > received; echo "Broadcast completed: result=-1" ;;
esac
`;
  writeFileSync(join(folder, "adb"), script, { mode: 0o755 });
  t.mock.method(console, "log", () => {});
  return {
    connect: (...serials) => writeFileSync(join(folder, "connected"), serials.map((serial) => `${serial}\n`).join("")),
    read: (file) => readFileSync(join(folder, file), "utf8"),
  };
}

const connection = { url: "https://mac.example", key: "the-key", apk: "app.apk" };

test("pairs a new watch, installs the app and connects it", async (t) => {
  const firstTryTimesOut = `"pair 192.0.2.7:33627 123456") [ -e tried ] && { echo watch-1 > connected; echo "Successfully paired"; exit; }
    touch tried; echo "protocol fault" >&2; exit 1 ;;`;
  const adb = fakeAdb(t, firstTryTimesOut);

  await setUpWatch({ ...connection, ask: async () => "123456" });

  const commands = adb.read("commands");
  assert.match(commands, /^-s watch-1 install -r app\.apk$/m);
  assert.match(commands, /am start -n local\.openbotwearos\/\.MainActivity/);
  assert.equal(adb.read("received"), "https://mac.example\nthe-key\n");
  assert.doesNotMatch(commands, /the-key/, "the watch would log it");
});

test("asks for the addresses when the network hides the watch", async (t) => {
  const adb = fakeAdb(
    t,
    `"mdns services") echo "discovery is off" >&2; exit 1 ;;
  "pair 192.0.2.7:1 123456") echo "Successfully paired" ;;
  "connect 192.0.2.7:2") echo watch-1 > connected ;;`,
  );
  const answers = ["123456", "192.0.2.7:1", "192.0.2.7:2"];

  await setUpWatch({ ...connection, ask: async () => answers.shift() });

  assert.match(adb.read("commands"), /^-s watch-1 install/m);
});

test("needs no answers when it already has the code and address", async (t) => {
  const adb = fakeAdb(t, `"pair 192.0.2.7:1 123456") echo watch-1 > connected; echo "Successfully paired" ;;`);

  await setUpWatch({ ...connection, pairAt: "192.0.2.7:1", code: "123456", ask: () => assert.fail("asked a question") });

  assert.match(adb.read("commands"), /^-s watch-1 install/m);
});

test("says why pairing failed", async (t) => {
  fakeAdb(t, `pair*) echo "Failed: Wrong password or connection was dropped." ;;`);

  await assert.rejects(setUpWatch({ ...connection, ask: async () => "000000" }), /Wrong password/);
});

test("picks the watch among other devices, and asks which one if there are two", async (t) => {
  const adb = fakeAdb(t);
  adb.connect("phone-1", "watch-1");
  await setUpWatch(connection);
  assert.match(adb.read("commands"), /^-s watch-1 install/m);

  adb.connect("phone-1", "watch-1", "watch-2");
  await assert.rejects(setUpWatch(connection), /ANDROID_SERIAL/);
  process.env.ANDROID_SERIAL = "watch-2";
  await setUpWatch(connection);
  assert.match(adb.read("commands"), /^-s watch-2 install/m);
});
