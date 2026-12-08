// Apply the fork's defaults before Electron and the bundled server initialize.
if (process.env.WORKSPACE_HOME) process.env.T3CODE_HOME = process.env.WORKSPACE_HOME;
else delete process.env.T3CODE_HOME;
process.env.T3CODE_DISABLE_AUTO_UPDATE = "true";
process.env.T3CODE_TELEMETRY_ENABLED = "false";
if (process.env.WORKSPACE_PORT) process.env.T3CODE_PORT = process.env.WORKSPACE_PORT;
else if (!process.env.VITE_DEV_SERVER_URL) delete process.env.T3CODE_PORT;

require("./compileCache.cjs");
require("./main.cjs");
