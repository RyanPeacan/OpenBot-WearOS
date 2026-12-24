import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

/** What adb said, even if the command failed or got stuck. */
function attempt(adb, args) {
  try {
    return adb(args, { timeout: 30_000 });
  } catch (error) {
    return `${error.stdout}${error.stderr}`;
  }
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
  const watches = readyDevices(adb(["devices"])).filter((serial) =>
    attempt(adb, ["-s", serial, "shell", "getprop ro.build.characteristics"]).includes("watch"),
  );
  if (watches.includes(process.env.ANDROID_SERIAL)) return process.env.ANDROID_SERIAL;
  if (watches.length > 1) {
    throw new Error(`Several watches are connected. Pick one, like: ANDROID_SERIAL=${watches[0]} node setup.mjs
Connected: ${watches.join(", ")}`);
  }
  return watches[0];
}

async function waitFor(look, seconds) {
  for (let left = seconds; left > 0; left -= 1) {
    const found = look();
    if (found) return found;
    await wait(1_000);
  }
}

async function pairWatch(adb, { pairAt, code, ask }) {
  const find = (type) => serviceAddress(attempt(adb, ["mdns", "services"]), type);

  if (!code) {
    console.log(PAIRING_STEPS);
    code = await ask("The 6-digit code on the watch: ");
  }
  pairAt ??= await waitFor(() => find("_adb-tls-pairing"), 10);
  pairAt ??= await ask("The IP address and port under the code: ");

  // The watch's Wi-Fi dozes, so the first try often times out.
  let answer;
  const paired = await waitFor(() => {
    answer = attempt(adb, ["pair", pairAt, code]);
    return answer.includes("Successfully paired");
  }, 4);
  if (!paired) {
    throw new Error(`Pairing failed: ${answer.trim()}
Open Pair new device again for a new code, then rerun setup.`);
  }

  console.log("Paired. Waiting for the watch to connect.");
  const watch = await waitFor(() => connectedWatch(adb), 10);
  if (watch) return watch;
  // Some networks block the discovery that adb normally connects through.
  const connectAt =
    find("_adb-tls-connect") ?? (await ask("The IP address and port at the top of the Wireless debugging screen: "));
  attempt(adb, ["connect", connectAt]);
  const connected = await waitFor(() => connectedWatch(adb), 10);
  if (!connected) throw new Error("The watch is paired but didn't connect. Turn Wireless debugging off and on, then rerun.");
  return connected;
}

async function downloadApp(folder) {
  const response = await fetch(LATEST_APP, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Couldn't download the app (${response.status}). Build it and pass --apk instead.`);
  const file = join(folder, "openbot-wearos.apk");
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  return file;
}

async function installApp(adb, watch, apk) {
  const folder = mkdtempSync(join(tmpdir(), "openbot-wearos-"));
  try {
    adb(["-s", watch, "install", "-r", apk ?? (await downloadApp(folder))]);
  } catch (error) {
    if (!error.stderr?.includes("UPDATE_INCOMPATIBLE")) throw error;
    throw new Error(`The watch has a copy with another signature. Remove it first: adb -s ${watch} uninstall ${PACKAGE}`);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

export async function setUpWatch({ url, key, apk, ...pairing }) {
  const adb = findAdb();
  const watch = connectedWatch(adb) ?? (await pairWatch(adb, pairing));
  await installApp(adb, watch, apk);

  // Over stdin: the watch logs the text of every adb command.
  const connect = `read -r url; read -r key; am broadcast --include-stopped-packages \
-n ${PACKAGE}/.ConnectReceiver --es url "$url" --es key "$key"`;
  const reply = adb(["-s", watch, "shell", connect], { input: `${url}\n${key}\n` });
  if (!reply.includes("result=-1")) throw new Error("The app didn't accept the connection.");
  adb(["-s", watch, "shell", `am start -n ${PACKAGE}/.MainActivity`]);
}
