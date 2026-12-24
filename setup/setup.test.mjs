import assert from "node:assert/strict";
import { test } from "node:test";
import { choosePort } from "./address.mjs";
import { readyDevices, serviceAddress } from "./watch.mjs";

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
