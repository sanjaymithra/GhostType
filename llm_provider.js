const { safeStorage } = require('electron');
const http = require('http');

class LLMProvider {
  // Encrypt the API key using Electron's native safeStorage (uses macOS Keychain)
  encryptKey(apiKey) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("Keychain encryption is not available on this platform.");
    }
    const buffer = safeStorage.encryptString(apiKey);
    return buffer.toString('hex');
  }

  // Decrypt the API key
  decryptKey(encryptedHex) {
    if (!encryptedHex) return "";
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("Keychain encryption is not available on this platform.");
    }
    const buffer = Buffer.from(encryptedHex, 'hex');
    return safeStorage.decryptString(buffer);
  }

  // Query installed models from local Ollama instance (GET /api/tags)
  listLocalModels() {
    return new Promise((resolve, reject) => {
      const options = {
        hostname: 'localhost',
        port: 11434,
        path: '/api/tags',
        method: 'GET',
        timeout: 5000
      };

      const req = http.request(options, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => body += chunk);
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`Ollama responded with status code ${res.statusCode}: ${body}`));
            return;
          }
          try {
            const parsed = JSON.parse(body);
            if (Array.isArray(parsed.models)) {
              const modelNames = parsed.models.map(m => m.name || m.model).filter(Boolean);
              resolve(modelNames);
            } else {
              resolve([]);
            }
          } catch (err) {
            reject(new Error(`Failed to parse Ollama model list: ${err.message}`));
          }
        });
      });

      req.on('error', (err) => {
        if (err.code === 'ECONNREFUSED') {
          reject(new Error("Ollama is not running (connection refused on port 11434). Run 'ollama serve' in your terminal."));
        } else {
          reject(new Error(`Could not query Ollama models: ${err.message}`));
        }
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error("Ollama connection timed out while checking installed models."));
      });

      req.end();
    });
  }

  // Generate response from local Ollama instance
  generateLocal(prompt, model = "mistral:latest", timeoutSec = 120) {
    return new Promise((resolve, reject) => {
      const postData = JSON.stringify({
        model: model,
        prompt: prompt,
        stream: false
      });

      const timeoutMs = (parseInt(timeoutSec, 10) || 120) * 1000;

      const options = {
        hostname: 'localhost',
        port: 11434,
        path: '/api/generate',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        },
        timeout: timeoutMs
      };

      const req = http.request(options, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => body += chunk);
        res.on('end', () => {
          if (res.statusCode !== 200) {
            try {
              const errParsed = JSON.parse(body);
              if (errParsed.error) {
                if (res.statusCode === 404 || errParsed.error.toLowerCase().includes('not found')) {
                  reject(new Error(`Model '${model}' not found in Ollama — run 'ollama pull ${model}' in terminal first.`));
                  return;
                }
                reject(new Error(`Ollama error (${res.statusCode}): ${errParsed.error}`));
                return;
              }
            } catch (_) {}

            if (res.statusCode === 404 || body.toLowerCase().includes('not found')) {
              reject(new Error(`Model '${model}' not found in Ollama — run 'ollama pull ${model}' in terminal first.`));
            } else {
              reject(new Error(`Ollama responded with status code ${res.statusCode}: ${body}`));
            }
            return;
          }
          try {
            const parsed = JSON.parse(body);
            if (parsed.response !== undefined) {
              resolve(parsed.response);
            } else {
              reject(new Error("Response field missing from Ollama output."));
            }
          } catch (err) {
            reject(new Error(`Failed to parse Ollama response: ${err.message}`));
          }
        });
      });

      req.on('error', (err) => {
        if (err.code === 'ECONNREFUSED') {
          reject(new Error("Could not connect to Ollama (http://localhost:11434). Please ensure Ollama is running (`ollama serve`)."));
        } else {
          reject(new Error(`Local Ollama request failed: ${err.message}`));
        }
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error(`Local Ollama request timed out after ${Math.round(timeoutMs / 1000)}s. The model may still be loading into RAM/VRAM. You can increase the timeout in Settings.`));
      });

      req.write(postData);
      req.end();
    });
  }

  // Helper to replace template fields in a nested object structure safely
  resolveTemplate(obj, modelName, prompt) {
    if (typeof obj === 'string') {
      return obj.replace(/\{\{model\}\}/g, modelName).replace(/\{\{prompt\}\}/g, prompt);
    } else if (Array.isArray(obj)) {
      return obj.map(item => this.resolveTemplate(item, modelName, prompt));
    } else if (obj !== null && typeof obj === 'object') {
      const res = {};
      for (const key in obj) {
        res[key] = this.resolveTemplate(obj[key], modelName, prompt);
      }
      return res;
    }
    return obj;
  }

  // Helper to resolve a dotted string path in a JSON object
  resolvePath(obj, pathStr) {
    if (!pathStr) return undefined;
    const parts = pathStr.split('.');
    let curr = obj;
    for (const part of parts) {
      if (curr === null || curr === undefined) return undefined;
      // Handle array indices
      if (/^\d+$/.test(part)) {
        curr = curr[parseInt(part, 10)];
      } else {
        curr = curr[part];
      }
    }
    return curr;
  }

  // Generate response from custom API endpoint
  generateAPI(prompt, apiKey, endpoint, modelName, reqTemplate, resPath, customHeaders = {}) {
    return new Promise((resolve, reject) => {
      try {
        if (!endpoint) {
          throw new Error("API Endpoint URL is required.");
        }
        const url = new URL(endpoint);
        const protocol = url.protocol === 'https:' ? require('https') : require('http');

        // Resolve request JSON template
        let parsedTemplate;
        try {
          parsedTemplate = JSON.parse(reqTemplate || '{}');
        } catch (e) {
          throw new Error(`Invalid request JSON template: ${e.message}`);
        }

        const resolvedBody = this.resolveTemplate(parsedTemplate, modelName, prompt);
        const postData = JSON.stringify(resolvedBody);

        // Build request headers
        const headers = {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        };

        // Standard header options based on endpoint or provider
        if (apiKey) {
          if (endpoint.includes('anthropic.com')) {
            headers['x-api-key'] = apiKey;
            headers['anthropic-version'] = '2023-06-01';
          } else {
            headers['Authorization'] = `Bearer ${apiKey}`;
          }
        }

        // Apply custom headers if defined
        if (customHeaders && typeof customHeaders === 'object') {
          for (const [key, val] of Object.entries(customHeaders)) {
            if (key && val) {
              const processedVal = typeof val === 'string' 
                ? val.replace(/\{\{apiKey\}\}/g, apiKey || '').replace(/\{\{api_key\}\}/g, apiKey || '') 
                : val;
              headers[key] = processedVal;
            }
          }
        }

        const options = {
          hostname: url.hostname,
          port: url.port || (url.protocol === 'https:' ? 443 : 80),
          path: url.pathname + url.search,
          method: 'POST',
          headers: headers,
          timeout: 60000
        };

        const req = protocol.request(options, (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => body += chunk);
          res.on('end', () => {
            if (res.statusCode < 200 || res.statusCode >= 300) {
              reject(new Error(`API responded with status code ${res.statusCode}: ${body}`));
              return;
            }
            try {
              const parsed = JSON.parse(body);
              const outputText = this.resolvePath(parsed, resPath);
              if (outputText !== undefined && typeof outputText === 'string') {
                resolve(outputText);
              } else {
                reject(new Error(`Failed to resolve response path "${resPath}" in API output: ${body}`));
              }
            } catch (err) {
              reject(new Error(`Failed to parse API response: ${err.message}`));
            }
          });
        });

        req.on('error', (err) => {
          reject(new Error(`API request failed: ${err.message}`));
        });

        req.on('timeout', () => {
          req.destroy();
          reject(new Error("API request timed out."));
        });

        req.write(postData);
        req.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}

module.exports = new LLMProvider();
