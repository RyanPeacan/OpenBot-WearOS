import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const PACKAGE = "local.openbotwearos";
const LATEST_APP = "https://github.com/RyanPeacan/OpenBot-WearOS/releases/latest/download/openbot-wearos.apk";

const PAIRING_STEPS = `
On the watch, on the same Wi-Fi as this Mac:
  1. Settings > System > About > Versions: tap Build number 7 times.
  2. Settings > Developer options: turn on ADB debugging.
  3. Wireless debugging: turn it on, then tap Pair new device.
Keep that screen open, and tap it now and then so it doesn't sleep.
`;

function findAdb() {
  const folders = [process.env.ANDROID_HOME, join(homedir(), "Library/Android/sdk")].filter(Boolean);
  const adb = ["adb", ...folders.map((folder) => join(folder, "platform-tools/adb"))].find(
    (command) => !spawnSync(command, ["version"]).error,
  );
  if (!adb) throw new Error("adb isn't installed. Get it with: brew install --cask android-platform-tools");
  return (args, options) => execFileSync(adb, args, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], ...options });
}

/** The address of a service in the output of `adb mdns services`. */
export function serviceAddress(listing, type) {
  const line = listing.split("\n").find((entry) => entry.includes(`${type}._tcp`));
  return line?.trim().split(/\s+/).at(-1);
}

export function readyDevices(listing) {
  return [...listing.matchAll(/^(\S+)\s+device\b/gm)].map((match) => match[1]);
}

function connectedWatch(adb) {
  return readyDevices(adb(["devices"])).find((serial) =>
    adb(["-s", serial, "shell", "getprop ro.build.characteristics"]).includes("watch"),
  );
}

async function waitFor(look, seconds) {
  for (let left = seconds; left > 0; left -= 1) {
    const found = look();
    if (found) return found;
    await wait(1_000);
  }
}

async function pairWatch(adb, ask) {
  console.log(PAIRING_STEPS);
  const code = await ask("The 6-digit code on the watch: ");
  const address =
    (await waitFor(() => serviceAddress(adb(["mdns", "services"]), "_adb-tls-pairing"), 10)) ??
    (await ask("The IP address and port under the code: "));

  // The watch's Wi-Fi dozes, so the first try often times out.
  const paired = await waitFor(() => {
    try {
      return adb(["pair", address, code]).includes("Successfully paired");
    } catch {
      return false;
    }
  }, 4);
  if (!paired) throw new Error("Pairing failed. Open Pair new device again for a new code, then rerun setup.");

  const watch = await waitFor(() => connectedWatch(adb), 20);
  if (!watch) throw new Error("The watch is paired but didn't connect. Turn Wireless debugging off and on, then rerun.");
  return watch;
}

async function downloadApp() {
  const response = await fetch(LATEST_APP);
  if (!response.ok) throw new Error(`Couldn't download the app (${response.status}). Build it and pass --apk instead.`);
  const file = join(mkdtempSync(join(tmpdir(), "openbot-wearos-")), "openbot-wearos.apk");
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  return file;
}

export async function setUpWatch({ url, key, apk, ask }) {
  const adb = findAdb();
  const watch = connectedWatch(adb) ?? (await pairWatch(adb, ask));
  const file = apk ?? (await downloadApp());
  try {
    adb(["-s", watch, "install", "-r", file]);
  } catch (error) {
    if (!error.stderr?.includes("UPDATE_INCOMPATIBLE")) throw error;
    throw new Error(`The watch has a copy with another signature. Remove it first: adb uninstall ${PACKAGE}`);
  }

  // Over stdin: the watch logs the text of every adb command.
  const connect = `read -r url; read -r key; am broadcast --include-stopped-packages \
-n ${PACKAGE}/.ConnectReceiver --es url "$url" --es key "$key"`;
  const reply = adb(["-s", watch, "shell", connect], { input: `${url}\n${key}\n` });
  if (!reply.includes("result=-1")) throw new Error("The app didn't accept the connection.");
  adb(["-s", watch, "shell", `am start -n ${PACKAGE}/.MainActivity`]);
}
