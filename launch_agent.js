const os = require("os");
const path = require("path");
const fs = require("fs");
const { execSync } = require("child_process");

const LABEL = "com.ghosttype.app";
const PLIST_PATH = path.join(os.homedir(), "Library", "LaunchAgents", LABEL + ".plist");

function getProgramArguments(app) {
  if (app && app.isPackaged) {
    return [process.execPath];
  }
  let electronPath = process.execPath;
  if (electronPath.toLowerCase().includes("node") && !electronPath.toLowerCase().includes("electron")) {
    const localElectron = path.join(__dirname, "node_modules", "electron", "dist", "Electron.app", "Contents", "MacOS", "Electron");
    if (fs.existsSync(localElectron)) {
      electronPath = localElectron;
    }
  }
  return [electronPath, path.resolve(__dirname)];
}

function generatePlistContent(app) {
  const args = getProgramArguments(app);
  const argsXml = args.map(arg => "        <string>" + arg + "</string>").join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${LABEL}</string>
    <key>ProgramArguments</key>
    <array>
${argsXml}
    </array>
    <key>KeepAlive</key>
    <dict>
        <key>SuccessfulExit</key>
        <false/>
    </dict>
    <key>ThrottleInterval</key>
    <integer>1</integer>
    <key>RunAtLoad</key>
    <true/>
    <key>ProcessType</key>
    <string>Interactive</string>
    <key>StandardErrorPath</key>
    <string>/tmp/ghosttype.err.log</string>
    <key>StandardOutPath</key>
    <string>/tmp/ghosttype.out.log</string>
</dict>
</plist>
`;
}

function isEnabled() {
  return fs.existsSync(PLIST_PATH);
}

function isLoaded() {
  if (process.platform !== "darwin") return false;
  try {
    const out = execSync(`launchctl list ${LABEL} 2>/dev/null`).toString();
    return out.includes(LABEL);
  } catch (e) {
    return false;
  }
}

function installAndLoad(app) {
  if (process.platform !== "darwin") return false;
  try {
    const launchAgentsDir = path.dirname(PLIST_PATH);
    if (!fs.existsSync(launchAgentsDir)) {
      fs.mkdirSync(launchAgentsDir, { recursive: true });
    }

    const content = generatePlistContent(app);
    const exists = fs.existsSync(PLIST_PATH);
    const currentContent = exists ? fs.readFileSync(PLIST_PATH, "utf8") : "";

    if (currentContent !== content) {
      fs.writeFileSync(PLIST_PATH, content, "utf8");
    }

    if (!isLoaded()) {
      try {
        execSync(`launchctl load -w "${PLIST_PATH}" 2>/dev/null || launchctl bootstrap gui/$(id -u) "${PLIST_PATH}" 2>/dev/null || true`);
      } catch (e) {
        console.warn("[LaunchAgent] Load warning:", e.message);
      }
    }
    console.log("[LaunchAgent] Active at:", PLIST_PATH);
    return true;
  } catch (err) {
    console.error("[LaunchAgent] Install error:", err);
    return false;
  }
}

function unloadAndRemove() {
  if (process.platform !== "darwin") return false;
  try {
    try {
      execSync(`launchctl bootout gui/$(id -u)/${LABEL} 2>/dev/null || launchctl unload -w "${PLIST_PATH}" 2>/dev/null || true`);
    } catch (e) {}

    if (fs.existsSync(PLIST_PATH)) {
      fs.unlinkSync(PLIST_PATH);
    }
    console.log("[LaunchAgent] Unloaded and removed.");
    return true;
  } catch (err) {
    console.error("[LaunchAgent] Unload error:", err);
    return false;
  }
}

function unloadOnly() {
  if (process.platform !== "darwin") return false;
  try {
    execSync(`launchctl bootout gui/$(id -u)/${LABEL} 2>/dev/null || launchctl unload "${PLIST_PATH}" 2>/dev/null || true`);
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = {
  LABEL,
  PLIST_PATH,
  isEnabled,
  isLoaded,
  installAndLoad,
  unloadAndRemove,
  unloadOnly
};
