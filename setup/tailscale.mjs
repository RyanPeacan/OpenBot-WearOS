import { spawnSync } from "node:child_process";

export const findTailscale = () =>
  ["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"].find(
    (command) => !spawnSync(command, ["version"]).error,
  );
