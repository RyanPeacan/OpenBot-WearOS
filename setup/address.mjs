import { execFileSync, spawnSync } from "node:child_process";
import { PORT } from "../bridge/server.mjs";
import { findTailscale } from "./tailscale.mjs";

const TARGET = `http://127.0.0.1:${PORT}`;
const FUNNEL_PORTS = [443, 8443, 10000];

/** Picks a public port that serves nothing else, because Funnel opens everything on its port. */
export function choosePort(config, host) {
  const handlersOn = (port) => config.Web?.[`${host}:${port}`]?.Handlers ?? {};
  const isOurs = (port) => handlersOn(port)["/"]?.Proxy === TARGET && Object.keys(handlersOn(port)).length === 1;
  const parts = [config, ...Object.values(config.Foreground ?? {})];
  const ours = FUNNEL_PORTS.find(isOurs);
  return {
    port: ours ?? FUNNEL_PORTS.find((port) => !parts.some((part) => part.TCP?.[port])),
    isPublic: Boolean(ours && config.AllowFunnel?.[`${host}:${ours}`]),
  };
}

function currentPort(tailscale) {
  const read = (...args) => JSON.parse(execFileSync(tailscale, [...args, "--json"], { encoding: "utf8" }));
  const { BackendState, Self } = read("status");
  if (BackendState !== "Running") return null;
  const host = Self.DNSName.replace(/\.$/, "");
  return { host, ...choosePort(read("serve", "status"), host) };
}

export async function openAddress(confirm) {
  const tailscale = findTailscale();
  if (!tailscale) throw new Error("Install Tailscale from https://tailscale.com/download, or pass --url.");
  const current = currentPort(tailscale);
  if (!current) throw new Error("Tailscale isn't connected. Sign in to it, then try again.");
  const { host, port, isPublic } = current;
  if (!port) throw new Error("Tailscale already uses every port that Funnel offers. Free one, or pass --url.");
  const url = port === 443 ? `https://${host}` : `https://${host}:${port}`;
  if (isPublic) return url;

  const question = `Your watch will reach this Mac at ${url}
That address is public, but the service behind it answers only to your watch's key.`;
  if (!(await confirm(question))) throw new Error("Stopped. Nothing was made public.");
  const args = ["funnel", "--bg", `--https=${port}`, String(PORT)];
  if (spawnSync(tailscale, args, { stdio: "inherit" }).status !== 0) {
    throw new Error("Tailscale couldn't turn on Funnel.");
  }
  return url;
}

/** Returns false if Tailscale isn't connected, because then it can't be told to close the address. */
export function closeAddress() {
  const tailscale = findTailscale();
  if (!tailscale) return true;
  const current = currentPort(tailscale);
  if (current?.isPublic) execFileSync(tailscale, ["funnel", `--https=${current.port}`, "off"]);
  return current !== null;
}
