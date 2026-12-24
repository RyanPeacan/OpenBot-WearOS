// Stops a commit or push that holds this computer's key, its address or its owner's details.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { findTailscale } from "../setup/tailscale.mjs";

const NEVER_COMMIT =
  /\.(apk|aab|jks|keystore|p12|pfx|pem|key|db|db-wal|db-shm|sqlite3?)$|(^|\/)(local\.properties|\.env[^/]*)$/i;

const git = (...args) => execFileSync("git", args, { maxBuffer: 2 ** 28 });
const lines = (buffer) => buffer.toString().split("\n").filter(Boolean);
const fileNames = (buffer) => new Set(buffer.toString().split("\0").filter(Boolean));
const readIfPresent = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim() : "");

function tailscaleStatus() {
  const cli = findTailscale();
  const status = cli && spawnSync(cli, ["status", "--json"], { encoding: "utf8", maxBuffer: 2 ** 28 });
  return status?.status === 0 ? JSON.parse(status.stdout) : {};
}

function privateTerms() {
  const { MagicDNSSuffix, Self } = tailscaleStatus();
  const computer = Self?.DNSName.split(".")[0] ?? "";
  // One per line. This file is outside the repo's contents, so it is never pushed.
  const extra = readIfPresent(join(git("rev-parse", "--git-common-dir").toString().trim(), "info/private-terms"));
  return [
    ["your key", readIfPresent(join(homedir(), "Library/Application Support/openbot-wearos/key"))],
    ["your Tailscale address", MagicDNSSuffix],
    // A short name, like "mac", would match ordinary words.
    ["your computer's name", computer.length > 8 ? computer : ""],
    ["your home folder", homedir()],
    ["your git email", spawnSync("git", ["config", "--global", "user.email"], { encoding: "utf8" }).stdout.trim()],
    ...extra.split("\n").map((term) => ["a term from .git/info/private-terms", term.trim()]),
  ].filter(([, term]) => term);
}

const terms = privateTerms();
const problems = new Set();

function check(where, content) {
  const text = Buffer.from(content).toString("latin1").toLowerCase();
  for (const [what, term] of terms) {
    if (text.includes(Buffer.from(term).toString("latin1").toLowerCase())) problems.add(`${where} contains ${what}`);
  }
}

function checkFile(where, name, content) {
  if (NEVER_COMMIT.test(name)) problems.add(`${where} must not be in the repo`);
  check(`The name of ${where}`, name);
  check(where, content);
}

function checkStaged() {
  for (const name of fileNames(git("diff", "--cached", "--name-only", "-z", "--diff-filter=d"))) {
    checkFile(name, name, git("show", `:${name}`));
  }
}

function checkCommit(commit) {
  const short = commit.slice(0, 8);
  check(`Commit ${short}: its author or message`, git("show", "-s", "--format=%an%n%ae%n%cn%n%ce%n%B", commit));
  // Without -m, git lists nothing for a merge commit.
  const changed = ["diff-tree", "--root", "-m", "-r", "--no-commit-id", "--name-only", "-z", "--diff-filter=d"];
  for (const name of fileNames(git(...changed, commit))) {
    checkFile(`${name} in ${short}`, name, git("show", `${commit}:${name}`));
  }
}

function checkTag(name, object) {
  if (git("cat-file", "-t", object).toString().trim() === "tag") check(name, git("cat-file", "-p", object));
}

function checkPush(remote) {
  for (const line of lines(readFileSync(0))) {
    const [, local, target] = line.split(" ");
    if (/^0+$/.test(local)) continue;
    check(`The name ${target}`, target);
    checkTag(target, local);
    lines(git("rev-list", local, "--not", `--remotes=${remote}`)).forEach(checkCommit);
  }
}

function checkEverything() {
  for (const line of lines(git("for-each-ref", "--format=%(refname) %(objectname)"))) checkTag(...line.split(" "));
  lines(git("rev-list", "--all")).forEach(checkCommit);
}

const [mode, remote] = process.argv.slice(2);
if (mode === "push") checkPush(remote);
else if (mode === "all") checkEverything();
else checkStaged();

if (problems.size > 0) {
  console.error(`Blocked, to keep private details out of the repo:\n${[...problems].map((p) => `  - ${p}`).join("\n")}`);
  process.exitCode = 1;
}
