import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const CELL_PIXELS = 72;
const run = promisify(execFile);

async function drawSheet(looks, file) {
  const work = await mkdtemp(join(tmpdir(), "openbot-wearos-"));
  const page = pathToFileURL(join(import.meta.dirname, "avatars/page.html"));
  page.hash = encodeURIComponent(JSON.stringify({ size: CELL_PIXELS, looks }));
  try {
    await run(CHROME, [
      "--headless",
      "--use-mock-keychain",
      "--hide-scrollbars",
      "--allow-file-access-from-files",
      "--default-background-color=00000000",
      "--timeout=20000",
      `--user-data-dir=${join(work, "profile")}`,
      `--window-size=${CELL_PIXELS * looks.length},${CELL_PIXELS}`,
      `--screenshot=${join(work, "sheet.png")}`,
      page.href,
    ]);
    await rename(join(work, "sheet.png"), file);
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

export function createAvatarSheets(cacheDir) {
  const drawing = new Set();
  const fileFor = (version) => join(cacheDir, `${version}.png`);

  return {
    /** The version of the sheet with these looks in a row, or null while it is still being drawn. */
    versionFor(looks) {
      const version = createHash("sha256").update(JSON.stringify([CELL_PIXELS, looks])).digest("hex").slice(0, 16);
      if (existsSync(fileFor(version))) return version;
      if (!drawing.has(version)) {
        drawing.add(version);
        mkdir(cacheDir, { recursive: true })
          .then(() => drawSheet(looks, fileFor(version)))
          .catch((error) => console.error(`Could not draw the avatars: ${error.message.split("\n")[0]}`));
      }
      return null;
    },
    read: (version) => readFile(fileFor(version)).catch(() => null),
  };
}
