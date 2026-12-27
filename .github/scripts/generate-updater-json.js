#!/usr/bin/env node
// Usage: node generate-updater-json.js <semver-version> <repo> <tag>
//
// Reads the .sig files in RELEASE_FILES_DIR and writes the Tauri updater manifest
// to OUTPUT_PATH (default: updater.json).
'use strict';

const fs = require('fs');
const path = require('path');
const { VersionEncoder } = require('./lib/encode-version');

class UpdaterManifest {
  static PLATFORMS = {
    'windows-x86_64': 'folium-client-windows-x64-updater.exe',
    'darwin-aarch64': 'folium-client-macos-arm64-updater.app.tar.gz',
    'linux-x86_64': 'folium-client-linux-x86_64.AppImage',
    'linux-aarch64': 'folium-client-linux-aarch64.AppImage',
  };

  constructor(version, repo, tag, releaseFilesDir) {
    this.version = version;
    this.releaseFilesDir = releaseFilesDir;
    this.baseUrl = `https://github.com/${repo}/releases/download/${tag}`;
  }

  platforms() {
    const platforms = {};
    for (const [platform, file] of Object.entries(UpdaterManifest.PLATFORMS)) {
      const signature = this.signature(`${file}.sig`);
      if (signature) {
        platforms[platform] = { signature, url: `${this.baseUrl}/${file}` };
      }
    }
    return platforms;
  }

  signature(filename) {
    const sigPath = path.join(this.releaseFilesDir, filename);
    return fs.existsSync(sigPath) ? fs.readFileSync(sigPath, 'utf8').trim() : null;
  }

  write(outputPath) {
    const platforms = this.platforms();
    if (Object.keys(platforms).length === 0) {
      console.error('No platform signatures found in ' + this.releaseFilesDir);
      process.exit(1);
    }

    // `version` is what the updater compares; `display_version` is what the client shows.
    const encoded = VersionEncoder.encode(this.version).display;
    const manifest = {
      version: encoded,
      display_version: this.version,
      notes: `Release ${this.version}`,
      pub_date: new Date().toISOString(),
      platforms,
    };

    const output = JSON.stringify(manifest, null, 2) + '\n';
    fs.writeFileSync(outputPath, output);
    console.log(`Generated updater manifest (${this.version} -> encoded ${encoded}):`);
    console.log(output);
    console.log(`Written to ${outputPath}`);
  }

  static run([version, repo, tag]) {
    if (!version || !repo || !tag) {
      console.error('Usage: node generate-updater-json.js <version> <repo> <tag>');
      process.exit(1);
    }
    const dir = process.env.RELEASE_FILES_DIR || './release-files';
    new UpdaterManifest(version, repo, tag, dir).write(process.env.OUTPUT_PATH || 'updater.json');
  }
}

UpdaterManifest.run(process.argv.slice(2));
