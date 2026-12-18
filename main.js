// Connects a GitHub Actions job to an Underpass network with no stored
// secret. The job asks GitHub for an identity token, which says which
// repository, branch and run it is; the coordination server swaps it for a
// one-time key if a trusted workflow (Keys → GitHub Actions in the dashboard)
// allows that job. Then the client is installed and joins as a temporary
// machine. post.js signs it out when the job ends.
//
// Node's standard library only, so there's nothing to install or bundle.
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const input = (name, fallback = "") => (process.env[`INPUT_${name.toUpperCase()}`] || "").trim() || fallback;

function fail(message) {
  console.log(`::error::${message}`);
  process.exit(1);
}

// Keeps a secret out of the job's logs.
const mask = (value) => console.log(`::add-mask::${value}`);

function append(file, key, value) {
  if (file) fs.appendFileSync(file, `${key}=${value}\n`);
}

// run runs a command, showing its output, and fails the step if it fails.
function run(cmd, args, env = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0) fail(`${cmd} ${args[0] ?? ""} failed (exit ${r.status ?? r.signal}).`);
}

// A name for the machine: gh-<repository>-<run ID>, as a DNS label.
function defaultHostname() {
  const repo = (process.env.GITHUB_REPOSITORY || "job").split("/").pop();
  const name = `gh-${repo}-${process.env.GITHUB_RUN_ID || Date.now()}`;
  return name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);
}

async function identityToken(audience) {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const token = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !token) {
    fail("This job can't get a GitHub identity token. Add `permissions: id-token: write` to the workflow or job.");
  }
  const res = await fetch(`${url}&audience=${encodeURIComponent(audience)}`, {
    headers: { Authorization: `bearer ${token}` },
  });
  if (!res.ok) fail(`GitHub didn't give an identity token (${res.status}).`);
  const { value } = await res.json();
  mask(value);
  return value;
}

async function main() {
  const trust = input("trust");
  const server = input("server", "https://coord.getunderpass.com").replace(/\/+$/, "");
  const audience = input("audience", "underpass");
  const download = input("download", `${server}/download/latest`).replace(/\/+$/, "");
  const hostname = input("hostname", defaultHostname());
  if (!trust) fail("Set `trust:` to the trusted workflow's ID, from the dashboard under Keys → GitHub Actions.");
  if (!server.startsWith("https://") || !download.startsWith("https://")) fail("`server` and `download` must be https:// URLs.");
  if (process.platform !== "linux" && process.platform !== "darwin") fail("This action runs on Linux and macOS runners.");

  // 1. Prove who this job is, and get a one-time key for it.
  const idToken = await identityToken(audience);
  const res = await fetch(`${server}/machine/ci/github`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trust, token: idToken }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) fail(`${server} didn't let this job join: ${body.error || res.statusText}`);
  const key = body.authKey;
  mask(key);

  // 2. Install the client and its background service. The install script
  // checks the download against the published checksums.
  const script = path.join(os.tmpdir(), "underpass-install.sh");
  const installer = await fetch(`${download}/install.sh`);
  if (!installer.ok) fail(`Couldn't download the installer from ${download}/install.sh (${installer.status}).`);
  fs.writeFileSync(script, await installer.text(), { mode: 0o700 });
  run("sh", [script], { UNDERPASS_NO_UP: "1", UNDERPASS_DOWNLOAD: download });

  // 3. Join. The key goes through the environment, never the command line.
  append(process.env.GITHUB_STATE, "joined", "true");
  run("sudo", ["--preserve-env=TAILNET_AUTH_KEY,TAILNET_SERVER", "underpass", "up", "--hostname", hostname], {
    TAILNET_AUTH_KEY: key,
    TAILNET_SERVER: server,
  });

  // 4. Check it's connected, and say where.
  const status = spawnSync("sudo", ["underpass", "status"], { encoding: "utf8" });
  const first = (status.stdout || "").split("\n")[0];
  const m = first.match(/^(\d+\.\d+\.\d+\.\d+)\s+(\S+)\s+connected/);
  if (!m) fail(`Joined, but not connected yet:\n${status.stdout}${status.stderr}`);
  append(process.env.GITHUB_OUTPUT, "ip", m[1]);
  append(process.env.GITHUB_OUTPUT, "name", m[2]);
  console.log(`Connected as ${m[2]} (${m[1]}).`);
}

main().catch((err) => fail(err?.message || String(err)));
