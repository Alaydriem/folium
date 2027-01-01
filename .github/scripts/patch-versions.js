#!/usr/bin/env node
// Usage: node patch-versions.js <version>
//
// Patches the version in the client's Cargo.toml, tauri.conf.json, Info.ios.plist and
// package.json, the server's Cargo.toml, and Cargo.lock.
'use strict';

const fs = require('fs');
const path = require('path');
const { VersionEncoder } = require('./lib/encode-version');

class VersionPatcher {
  constructor(version, rootDir) {
    this.version = version;
    this.rootDir = rootDir;
    const encoded = VersionEncoder.encode(version);
    // Tauri uses `version` for CFBundleShortVersionString and mangles a semver
    // prerelease tag there, so Apple platforms get three numeric components.
    this.displayVersion = `${encoded.major}.${encoded.minor}.${encoded.encodedPatch}`;
    this.versionCode = VersionEncoder.versionCode(version);
  }

  read(filePath) {
    if (!fs.existsSync(filePath)) {
      console.error(`File not found: ${filePath}`);
      process.exit(1);
    }
    return fs.readFileSync(filePath, 'utf8');
  }

  patchCargoToml(filePath) {
    const updated = this.read(filePath).replace(/^version\s*=\s*"[^"]*"/m, `version = "${this.version}"`);
    fs.writeFileSync(filePath, updated);
    console.log(`Patched: ${filePath}`);
  }

  patchTauriConf(filePath) {
    const content = JSON.parse(this.read(filePath));
    const bundleVersion = String(this.versionCode);

    content.version = this.displayVersion;
    content.bundle.android ||= {};
    content.bundle.android.versionCode = this.versionCode;
    content.bundle.iOS ||= {};
    content.bundle.iOS.bundleVersion = bundleVersion;
    content.bundle.macOS ||= {};
    content.bundle.macOS.bundleVersion = bundleVersion;

    fs.writeFileSync(filePath, JSON.stringify(content, null, 2) + '\n');
    console.log(
      `Patched: ${filePath} (version: ${this.displayVersion}, versionCode: ${this.versionCode}, bundleVersion: ${bundleVersion})`,
    );
  }

  patchPackageJson(filePath) {
    const content = JSON.parse(this.read(filePath));
    content.version = this.version;
    fs.writeFileSync(filePath, JSON.stringify(content, null, 2) + '\n');
    console.log(`Patched: ${filePath}`);
  }

  patchInfoPlist(filePath) {
    if (!fs.existsSync(filePath)) {
      console.log(`Skipping (not found): ${filePath}`);
      return;
    }
    const content = fs
      .readFileSync(filePath, 'utf8')
      .replace(/(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]*/, `$1${this.displayVersion}`)
      .replace(/(<key>CFBundleVersion<\/key>\s*<string>)[^<]*/, `$1${this.versionCode}`);
    fs.writeFileSync(filePath, content);
    console.log(
      `Patched: ${filePath} (CFBundleShortVersionString: ${this.displayVersion}, CFBundleVersion: ${this.versionCode})`,
    );
  }

  patchCargoLock(filePath, packageName) {
    if (!fs.existsSync(filePath)) {
      console.log(`Skipping (not found): ${filePath}`);
      return;
    }
    const pattern = new RegExp(`(\\[\\[package\\]\\]\\nname = "${packageName}"\\nversion = ")[^"]*"`);
    const updated = fs.readFileSync(filePath, 'utf8').replace(pattern, `$1${this.version}"`);
    fs.writeFileSync(filePath, updated);
    console.log(`Patched: ${filePath} (${packageName} -> ${this.version})`);
  }

  patchAll() {
    console.log(`Patching files to version ${this.version}...`);
    console.log(`Android versionCode will be: ${this.versionCode}`);
    console.log('');

    this.patchCargoToml(path.join(this.rootDir, 'client/src-tauri/Cargo.toml'));
    this.patchCargoLock(path.join(this.rootDir, 'Cargo.lock'), 'folium');
    this.patchCargoToml(path.join(this.rootDir, 'server/Cargo.toml'));
    this.patchCargoLock(path.join(this.rootDir, 'Cargo.lock'), 'folium-server');
    this.patchTauriConf(path.join(this.rootDir, 'client/src-tauri/tauri.conf.json'));
    this.patchInfoPlist(path.join(this.rootDir, 'client/src-tauri/Info.ios.plist'));
    this.patchPackageJson(path.join(this.rootDir, 'client/package.json'));

    console.log('');
    console.log(`All files patched to version ${this.version}`);
  }

  static run([version], rootDir) {
    if (!version) {
      console.error('Usage: node patch-versions.js <version>');
      process.exit(1);
    }
    new VersionPatcher(version, rootDir).patchAll();
  }
}

VersionPatcher.run(process.argv.slice(2), path.resolve(__dirname, '../..'));
