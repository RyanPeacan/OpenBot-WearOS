import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

const root = join(import.meta.dirname, "..");
const status = { MagicDNSSuffix: "tail-fake.ts.net", Self: { DNSName: "janes-computer.tail-fake.ts.net." } };
let folder, repo, env;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "check-private-"));
  repo = join(folder, "repo");
  const home = join(folder, "home");
  const keyFolder = join(home, "Library/Application Support/openbot-wearos");
  mkdirSync(keyFolder, { recursive: true });
  writeFileSync(join(keyFolder, "key"), "FAKE-KEY");
  writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = jane\n\temail = jane@private.example\n");
  const bin = join(folder, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "tailscale"), `#!/bin/sh\necho '${JSON.stringify(status)}'\n`, { mode: 0o755 });
  env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` };

  spawnSync("git", ["init", "-q", "--bare", join(folder, "origin.git")]);
  spawnSync("git", ["init", "-q", "--bare", join(folder, "backup.git")]);
  spawnSync("git", ["init", "-q", "-b", "main", repo]);
  for (const part of ["scripts/check-private.mjs", "setup/tailscale.mjs", ".githooks"]) {
    cpSync(join(root, part), join(repo, part), { recursive: true });
  }
  git("config", "core.hooksPath", ".githooks");
  git("config", "user.email", "jane@users.noreply.github.com");
  git("remote", "add", "origin", "../origin.git");
  git("remote", "add", "backup", "../backup.git");
  assert.equal(commit("README.md", "hello").status, 0);
  assert.equal(git("push", "-q", "origin", "main").status, 0);
});

afterEach(() => rmSync(folder, { recursive: true }));

const git = (...args) => spawnSync("git", args, { cwd: repo, env, encoding: "utf8" });

function commit(name, content, ...options) {
  writeFileSync(join(repo, name), content);
  git("add", "-A", "-f");
  return git("commit", "-q", "-m", "change", ...options);
}

function assertBlocked(result, reason) {
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, reason);
}

test("lets clean work through, whatever the files are called", () => {
  assert.equal(commit("café ☕.txt", "hello").status, 0);
  assert.equal(git("push", "-q", "origin", "main").status, 0);
});

test("blocks private details in a commit", () => {
  for (const [content, reason] of [
    ["key: fake-key", /your key/],
    ["https://x.tail-fake.ts.net", /your Tailscale address/],
    ["ssh janes-computer", /your computer's name/],
    ["mail jane@private.example", /your git email/],
  ]) {
    assertBlocked(commit("café.txt", content), reason);
  }
});

test("blocks files that never belong in the repo", () => {
  for (const name of ["app.apk", "local.properties", "openbot.db-wal", "server.key", ".env.local"]) {
    assertBlocked(commit(name, "x"), /must not be in the repo/);
    rmSync(join(repo, name));
  }
});

test("blocks a push of something that was added in a merge", () => {
  git("switch", "-q", "-c", "side");
  commit("side.txt", "side");
  git("switch", "-q", "main");
  commit("main.txt", "main");
  git("merge", "-q", "--no-commit", "side");
  commit("main.txt", "FAKE-KEY", "--no-verify");

  assertBlocked(git("push", "-q", "origin", "main"), /main\.txt in \w+ contains your key/);
});

test("blocks a push of something that was removed again", () => {
  commit("a.txt", "FAKE-KEY", "--no-verify");
  commit("a.txt", "clean");

  assertBlocked(git("push", "-q", "origin", "main"), /a\.txt in \w+ contains your key/);
});

test("blocks a tag or branch that names private details", () => {
  git("tag", "-a", "v1", "-m", "built on janes-computer");
  assertBlocked(git("push", "-q", "origin", "v1"), /refs\/tags\/v1 contains your computer's name/);

  git("branch", "janes-computer");
  assertBlocked(git("push", "-q", "origin", "janes-computer"), /your computer's name/);
});

test("checks commits that only another remote has", () => {
  commit("a.txt", "FAKE-KEY", "--no-verify");
  assert.equal(git("push", "-q", "--no-verify", "backup", "main").status, 0);

  assertBlocked(git("push", "-q", "origin", "main"), /your key/);
});
