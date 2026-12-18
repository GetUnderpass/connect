// Runs when the job ends, even if it failed: signs the machine out, which
// removes it from the network right away (it joined as a temporary
// machine, so it would also go after 10 minutes offline).
"use strict";

const { spawnSync } = require("node:child_process");

if (process.env.STATE_joined === "true") {
  const r = spawnSync("sudo", ["underpass", "logout"], { stdio: "inherit" });
  if (r.status !== 0) console.log("::warning::Couldn't sign out; the machine is removed after 10 minutes offline anyway.");
}
