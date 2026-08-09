const { spawn, execSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

class OllamaManager {
  constructor() {
    this.childProcess = null;
    this.isStartedByUs = false;
    this.idleTimer = null;
    this.idleTimeoutMs = 5 * 60 * 1000; // Default 5 minutes
    this.cachedBinaryPath = null;
  }

  // Resolves the absolute path to the ollama binary on macOS / Linux / Windows
  resolveOllamaPath() {
    // 1. Check cached path if still valid and executable
    if (this.cachedBinaryPath && fs.existsSync(this.cachedBinaryPath)) {
      return this.cachedBinaryPath;
    }

    // 2. Candidate installation paths (Homebrew Apple Silicon, Intel, standard system, App bundle)
    const homeDir = os.homedir();
    const candidatePaths = [
      '/opt/homebrew/bin/ollama',                                   // Homebrew Apple Silicon (M1/M2/M3/M4)
      '/usr/local/bin/ollama',                                     // Homebrew Intel / standard macOS CLI
      '/usr/bin/ollama',                                           // Standard unix bin
      path.join(homeDir, '.ollama', 'bin', 'ollama'),              // User-local directory
      path.join(homeDir, 'bin', 'ollama'),                         // User ~/bin directory
      '/Applications/Ollama.app/Contents/Resources/ollama',        // Ollama desktop application internal binary
      path.join(homeDir, 'Applications', 'Ollama.app', 'Contents', 'Resources', 'ollama')
    ];

    for (const candidate of candidatePaths) {
      if (fs.existsSync(candidate)) {
        try {
          fs.accessSync(candidate, fs.constants.X_OK);
          this.cachedBinaryPath = candidate;
          console.log(`[OllamaManager] Found Ollama binary at: ${candidate}`);
          return candidate;
        } catch (e) {}
      }
    }

    // 3. Fallback: Query login shell to evaluate user environment PATH
    try {
      const shellCmd = process.platform === 'darwin'
        ? '/bin/zsh -l -c "which ollama"'
        : 'which ollama';
      const output = execSync(shellCmd, { encoding: 'utf8', timeout: 3000 }).trim();
      if (output && fs.existsSync(output)) {
        this.cachedBinaryPath = output;
        console.log(`[OllamaManager] Found Ollama binary via shell: ${output}`);
        return output;
      }
    } catch (e) {}

    this.cachedBinaryPath = null;
    return null;
  }

  // Health check helper to verify if Ollama server is responding
  checkHealth() {
    return new Promise((resolve) => {
      const req = http.get('http://localhost:11434/api/tags', { timeout: 1000 }, (res) => {
        resolve(res.statusCode === 200);
      });
      req.on('error', () => {
        resolve(false);
      });
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    });
  }

  // Starts the Ollama server if it is not already running
  async startServer() {
    this.clearIdleTimer();

    const isRunning = await this.checkHealth();
    if (isRunning) {
      console.log("Ollama is already running independently.");
      return true;
    }

    if (this.childProcess) {
      console.log("Ollama subprocess is already running or launching.");
      return this.pollConnection();
    }

    const binaryPath = this.resolveOllamaPath();
    if (!binaryPath) {
      const friendlyMsg = "Ollama was not found on this Mac. Please install it from https://ollama.com, or check that it is installed in a standard location (/opt/homebrew/bin/ollama or /usr/local/bin/ollama).";
      const err = new Error(friendlyMsg);
      err.code = 'ENOENT';
      throw err;
    }

    console.log(`Launching local Ollama serve subprocess with: ${binaryPath}`);
    try {
      this.childProcess = spawn(binaryPath, ['serve'], {
        stdio: 'ignore', // Discard stdout/stderr, no terminal window
        detached: false
      });
      this.isStartedByUs = true;

      this.childProcess.on('error', (err) => {
        console.error("[OllamaManager] Ollama subprocess error:", err);
        this.childProcess = null;
        this.isStartedByUs = false;
        this.cachedBinaryPath = null; // Invalidate cache on failure
      });

      // Handle sudden crash or unexpected exit of subprocess
      this.childProcess.on('exit', (code) => {
        console.log(`Ollama subprocess exited with code ${code}`);
        this.childProcess = null;
        this.isStartedByUs = false;
      });
    } catch (spawnErr) {
      this.cachedBinaryPath = null;
      throw new Error(`Failed to launch Ollama binary at ${binaryPath}: ${spawnErr.message}`);
    }

    const isConnected = await this.pollConnection();
    if (!isConnected) {
      this.stopServer();
      throw new Error("Local Ollama server failed to start or respond within 15 seconds.");
    }

    return true;
  }

  // Poll connection helper
  pollConnection() {
    return new Promise(async (resolve) => {
      const startTime = Date.now();
      const timeoutMs = 15000; // 15 seconds connection timeout

      const checkInterval = setInterval(async () => {
        const isHealthy = await this.checkHealth();
        if (isHealthy) {
          clearInterval(checkInterval);
          console.log("Successfully connected to local Ollama server.");
          resolve(true);
          return;
        }

        if (Date.now() - startTime > timeoutMs) {
          clearInterval(checkInterval);
          console.error("Timeout waiting for local Ollama server response.");
          resolve(false);
        }
      }, 500);
    });
  }

  // Stops the Ollama server (only if it was started by us)
  stopServer() {
    this.clearIdleTimer();
    if (this.childProcess && this.isStartedByUs) {
      console.log("Stopping local Ollama serve subprocess...");
      try {
        this.childProcess.kill();
      } catch (err) {
        console.error("Failed to kill Ollama subprocess:", err);
      }
      this.childProcess = null;
      this.isStartedByUs = false;
    }
  }

  // Configures the idle timeout
  setIdleTimeout(minutes) {
    const val = parseFloat(minutes);
    if (!isNaN(val) && val > 0) {
      this.idleTimeoutMs = val * 60 * 1000;
    }
  }

  // Resets the idle auto-termination timer
  resetIdleTimer() {
    this.clearIdleTimer();
    if (this.childProcess && this.isStartedByUs) {
      console.log(`Setting Ollama idle auto-termination timer to ${this.idleTimeoutMs / 60000} mins...`);
      this.idleTimer = setTimeout(() => {
        console.log("Ollama idle timeout reached.");
        this.stopServer();
      }, this.idleTimeoutMs);
    }
  }

  // Clears the idle timer
  clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
}

module.exports = new OllamaManager();
