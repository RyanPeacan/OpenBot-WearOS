// Stops a commit or push that holds this computer's key, its address or its owner's details.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const NEVER_COMMIT = /\.(apk|aab|jks|keystore|p12|pem|db|sqlite)$|(^|\/)(local\.properties|\.env[^/]*)$/i;

const git = (...args) => execFileSync("git", args, { maxBuffer: 2 ** 28 });
const lines = (buffer) => buffer.toString().split("\n").filter(Boolean);
const readIfPresent = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim() : "");

function privateTerms() {
  const support = join(homedir(), "Library/Application Support");
  const tailscale = spawnSync("tailscale", ["status", "--json"], { encoding: "utf8", maxBuffer: 2 ** 28 });
  const network = tailscale.status === 0 ? JSON.parse(tailscale.stdout) : {};
  // One per line. This file is outside the repo's contents, so it is never pushed.
  const extra = readIfPresent(join(git("rev-parse", "--git-common-dir").toString().trim(), "info/private-terms"));
  return [
    ["your key", readIfPresent(join(support, "openbot-wearos/key"))],
    ["your Tailscale address", network.MagicDNSSuffix],
    ["your home folder", homedir()],
    ["your git email", spawnSync("git", ["config", "--global", "user.email"], { encoding: "utf8" }).stdout.trim()],
    ...extra.split("\n").map((term) => ["a term from .git/info/private-terms", term.trim()]),
  ].filter(([, term]) => term);
}

const terms = privateTerms();
const problems = new Set();

function check(where, content) {
  const text = content.toString("latin1").toLowerCase();
  for (const [what, term] of terms) {
    if (text.includes(Buffer.from(term).toString("latin1").toLowerCase())) problems.add(`${where} contains ${what}`);
  }
}

function checkFile(where, name, content) {
  if (NEVER_COMMIT.test(name)) problems.add(`${where} must not be in the repo`);
  check(`The name of ${where}`, Buffer.from(name));
  check(where, content);
}

function checkStaged() {
  for (const name of lines(git("diff", "--cached", "--name-only", "--diff-filter=ACMR"))) {
    checkFile(name, name, git("show", `:${name}`));
  }
}

function checkCommit(commit) {
  const short = commit.slice(0, 8);
  check(`Commit ${short}: its author or message`, git("show", "-s", "--format=%an%n%ae%n%cn%n%ce%n%B", commit));
  const files = lines(git("diff-tree", "--root", "-r", "--no-commit-id", "--name-only", "--diff-filter=ACMR", commit));
  for (const name of files) checkFile(`${name} in ${short}`, name, git("show", `${commit}:${name}`));
}

function checkPush() {
  for (const line of lines(readFileSync(0))) {
    const [, local] = line.split(" ");
    if (/^0+$/.test(local)) continue;
    lines(git("rev-list", local, "--not", "--remotes")).forEach(checkCommit);
  }
}

if (process.argv[2] === "push") checkPush();
else if (process.argv[2] === "all") lines(git("rev-list", "--all")).forEach(checkCommit);
else checkStaged();

if (problems.size > 0) {
  console.error(`Blocked, to keep private details out of the repo:\n${[...problems].map((p) => `  - ${p}`).join("\n")}`);
  process.exitCode = 1;
}
