const path = require("path");
const { execFileSync } = require("child_process");
const { BACKEND_ROOT, buildSanitizedBaseEnv } = require("../../helpers/e2e-env-bridge.cjs");

const BRIDGE_SCRIPT = path.join(BACKEND_ROOT, "tests", "Support", "DriveE2E", "stage4_bridge_action.php");

/**
 * Jalankan action bridge PHP terisolasi (INTEGRATION_E2E) secara sinkron dengan stdin JSON.
 */
function runStage4Bridge(action, payload = {}) {
  const env = buildSanitizedBaseEnv();
  env.E2E_PROFILE = "INTEGRATION_E2E";

  const stdout = execFileSync("php", [BRIDGE_SCRIPT], {
    cwd: BACKEND_ROOT,
    env,
    input: JSON.stringify({ action, ...payload }),
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });

  return JSON.parse(stdout.trim());
}

module.exports = {
  runStage4Bridge,
};
