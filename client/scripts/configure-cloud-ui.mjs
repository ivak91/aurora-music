import fs from 'fs';
import path from 'path';

const cloudUrl = (process.env.AURORA_CLOUD_URL || '').trim().replace(/\/+$/, '');
const configPath = path.resolve('capacitor.config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

if (cloudUrl && (cloudUrl.startsWith('https://') || cloudUrl.startsWith('http://'))) {
  config.server = config.server || {};
  config.server.url = cloudUrl;
  config.server.cleartext = cloudUrl.startsWith('http://');
  const host = new URL(cloudUrl).hostname;
  config.server.allowNavigation = Array.from(
    new Set([...(config.server.allowNavigation || []), host, `*.${host}`])
  );
  console.log(`[Cloud UI OTA] Enabled live Cloud UI URL: ${cloudUrl}`);
} else {
  if (config.server && 'url' in config.server) {
    delete config.server.url;
  }
  console.log('[Cloud UI OTA] AURORA_CLOUD_URL not set -> using bundled offline webDir (dist).');
}

fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
