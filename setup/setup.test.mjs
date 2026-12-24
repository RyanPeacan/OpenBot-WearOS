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

// Knows one watch, which times out on the first try to pair.
const FAKE_ADB = `#!/bin/sh
cd "$(dirname "$0")"
echo "$*" >> commands
case "$*" in
  devices) echo "List of devices attached"; [ ! -e paired ] || printf 'watch-1\\tdevice\\n' ;;
  "mdns services") printf 'adb-x\\t_adb-tls-pairing._tcp\\t192.0.2.7:33627\\n' ;;
  "pair 192.0.2.7:33627 123456")
    [ -e tried ] || { touch tried; echo "protocol fault" >&2; exit 1; }
    touch paired; echo "Successfully paired to 192.0.2.7:33627" ;;
  *ro.build.characteristics*) echo "nosdcard,watch" ;;
  *"am broadcast"*) cat > received; echo "Broadcast completed: result=-1" ;;
esac
`;

test("pairs a new watch, installs the app and connects it", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "openbot-wearos-"));
  const { PATH } = process.env;
  t.after(() => {
    process.env.PATH = PATH;
    rmSync(folder, { recursive: true });
  });
  writeFileSync(join(folder, "adb"), FAKE_ADB, { mode: 0o755 });
  process.env.PATH = `${folder}:${PATH}`;
  t.mock.method(console, "log", () => {});

  await setUpWatch({ url: "https://mac.example", key: "the-key", apk: "app.apk", ask: async () => "123456" });

  const commands = readFileSync(join(folder, "commands"), "utf8");
  assert.match(commands, /^-s watch-1 install -r app\.apk$/m);
  assert.match(commands, /am start -n local\.openbotwearos\/\.MainActivity/);
  assert.equal(readFileSync(join(folder, "received"), "utf8"), "https://mac.example\nthe-key\n");
  assert.doesNotMatch(commands, /the-key/, "the watch would log it");
});
