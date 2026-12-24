import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { PORT } from "../bridge/server.mjs";

const LABEL = "local.openbot-wearos";
const library = join(homedir(), "Library");
const support = join(library, "Application Support/openbot-wearos");
const agents = join(library, "LaunchAgents");
const plist = join(agents, `${LABEL}.plist`);
const domain = `gui/${userInfo().uid}`;

const launchAgent = {
  Label: LABEL,
  ProgramArguments: [process.execPath, "--disable-warning=ExperimentalWarning", join(support, "bridge/server.mjs")],
  RunAtLoad: true,
  KeepAlive: true,
  StandardErrorPath: join(support, "error.log"),
};

function stop() {
  try {
    execFileSync("launchctl", ["bootout", `${domain}/${LABEL}`], { stdio: "ignore" });
  } catch {
    // It wasn't running.
  }
}

function removeAgent() {
  stop();
  rmSync(plist, { force: true });
}

async function start() {
  // launchd refuses for a moment while the old service is still shutting down.
  for (let triesLeft = 10; ; triesLeft -= 1) {
    try {
      return execFileSync("launchctl", ["bootstrap", domain, plist], { stdio: "pipe" });
    } catch (error) {
      if (triesLeft === 0) throw error;
      await wait(500);
    }
  }
}

async function firstAnswer(key) {
  for (let triesLeft = 20; triesLeft > 0; triesLeft -= 1) {
    await wait(500);
    const headers = { Authorization: `Bearer ${key}` };
    const response = await fetch(`http://127.0.0.1:${PORT}/bots`, { headers }).catch(() => null);
    if (response?.ok) return response.json();
  }
  throw new Error(`The service didn't start. See ${join(support, "error.log")}`);
}

export async function installService({ newKey }) {
  if (!existsSync(join(library, "Application Support/OpenBot/openbot.db"))) {
    throw new Error("OpenBot's data isn't on this Mac. Install OpenBot and open it once first.");
  }
  mkdirSync(support, { recursive: true, mode: 0o700 });
  mkdirSync(agents, { recursive: true });
  rmSync(join(support, "bridge"), { recursive: true, force: true });
  cpSync(join(import.meta.dirname, "../bridge"), join(support, "bridge"), { recursive: true });
  const keyFile = join(support, "key");
  if (newKey || !existsSync(keyFile)) {
    writeFileSync(keyFile, randomBytes(32).toString("base64url"), { mode: 0o600 });
  }
  execFileSync("plutil", ["-convert", "xml1", "-o", plist, "-"], { input: JSON.stringify(launchAgent) });
  stop();
  await start();
  const key = readFileSync(keyFile, "utf8");
  try {
    return { key, status: await firstAnswer(key) };
  } catch (error) {
    // Otherwise launchd would keep restarting a service that can't run.
    removeAgent();
    throw error;
  }
}

export function removeService() {
  removeAgent();
  rmSync(support, { recursive: true, force: true });
}
