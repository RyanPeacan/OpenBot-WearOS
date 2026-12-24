import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

const HELP = `Sets up this Mac and your watch. Safe to run again.

  node setup.mjs

  --url <https address>  Use your own address instead of Tailscale Funnel
  --apk <file>           Install this app file instead of the latest release
  --new-key              Make a new key. Watches with the old one stop working at once
  --remove               Remove the service, its key and its address from this Mac

To run without questions:
  --yes                  Agree to the public address
  --pair <address>       The IP address and port under the watch's pairing code
  --code <code>          The watch's 6-digit pairing code
`;

async function ask(question) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const noAnswer = new Promise((_, reject) => {
    terminal.once("close", () => reject(new Error("\nStopped: setup needs an answer to go on.")));
  });
  try {
    return (await Promise.race([terminal.question(question), noAnswer])).trim();
  } finally {
    terminal.close();
  }
}

function ownAddress(text) {
  const url = URL.parse(text);
  if (url?.protocol !== "https:") throw new Error("--url must be an https address, like https://mac.example.com");
  return url.href.replace(/\/+$/, "");
}

async function main() {
  const { values: options } = parseArgs({
    options: {
      url: { type: "string" },
      apk: { type: "string" },
      "new-key": { type: "boolean" },
      remove: { type: "boolean" },
      yes: { type: "boolean" },
      pair: { type: "string" },
      code: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (options.help) return console.log(HELP);
  if (process.platform !== "darwin") throw new Error("Setup only works on a Mac for now.");
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 24 || (major === 24 && minor < 2)) throw new Error("Setup needs Node 24.2 or newer.");
  const chosenUrl = options.url && ownAddress(options.url);

  // Loaded late: older versions of Node can't even read these files.
  const { installService, removeService } = await import("./setup/service.mjs");
  const { openAddress, closeAddress } = await import("./setup/address.mjs");
  const { setUpWatch } = await import("./setup/watch.mjs");

  if (options.remove) {
    removeService();
    if (!closeAddress()) {
      console.log("Tailscale isn't connected. If you used its address, connect it and run this again to close that too.");
    }
    return console.log("Removed. To remove the app too: adb uninstall local.openbotwearos");
  }

  const { key, status } = await installService({ newKey: options["new-key"] });
  const reachable = status.bots.filter((bot) => bot.canSend).length;
  console.log(`Service running: ${status.bots.length} bots, ${reachable} can receive messages.`);
  if (!status.online) console.log("OpenBot is closed. Open it to send messages.");

  const confirm = async (text) => {
    console.log(text);
    return options.yes || /^y(es)?$/i.test(await ask("Continue? [y/N] "));
  };
  const url = chosenUrl ?? (await openAddress(confirm));
  console.log(`Address: ${url}`);

  await setUpWatch({ url, key, apk: options.apk, pairAt: options.pair, code: options.code, ask });
  console.log("Done. Bots is open on your watch. You can turn Wireless debugging off again.");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
