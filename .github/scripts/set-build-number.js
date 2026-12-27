#!/usr/bin/env node
// Usage: node set-build-number.js <build_number>
//
// Sets the build number in tauri.conf.json and Info.ios.plist. The display
// version stays as it is.
'use strict';

const fs = require('fs');
const path = require('path');

class BuildNumberPatcher {
  constructor(buildNumber, rootDir) {
    this.buildNumber = buildNumber;
    this.rootDir = rootDir;
  }

  patchTauriConf(filePath) {
    if (!fs.existsSync(filePath)) {
      console.error(`File not found: ${filePath}`);
      process.exit(1);
    }
    const conf = JSON.parse(fs.readFileSync(filePath, 'utf8'));

    conf.bundle.android ||= {};
    conf.bundle.android.versionCode = this.buildNumber;
    conf.bundle.iOS ||= {};
    conf.bundle.iOS.bundleVersion = String(this.buildNumber);
    conf.bundle.macOS ||= {};
    conf.bundle.macOS.bundleVersion = String(this.buildNumber);

    fs.writeFileSync(filePath, JSON.stringify(conf, null, 2) + '\n');
    console.log(`Patched: ${filePath}`);
    console.log(`  android.versionCode = ${this.buildNumber}`);
    console.log(`  iOS.bundleVersion   = "${this.buildNumber}"`);
    console.log(`  macOS.bundleVersion = "${this.buildNumber}"`);
  }

  patchInfoPlist(filePath) {
    if (!fs.existsSync(filePath)) {
      console.log(`Skipping (not found): ${filePath}`);
      return;
    }
    const plist = fs
      .readFileSync(filePath, 'utf8')
      .replace(/(<key>CFBundleVersion<\/key>\s*<string>)[^<]*/, `$1${this.buildNumber}`);
    fs.writeFileSync(filePath, plist);
    console.log(`Patched: ${filePath}`);
    console.log(`  CFBundleVersion = "${this.buildNumber}"`);
  }

  static run([argument], rootDir) {
    const buildNumber = parseInt(argument, 10);
    if (isNaN(buildNumber) || buildNumber <= 0) {
      console.error('Usage: node set-build-number.js <build_number>');
      console.error('  build_number must be a positive integer');
      process.exit(1);
    }
    const patcher = new BuildNumberPatcher(buildNumber, rootDir);
    patcher.patchTauriConf(path.join(rootDir, 'client/src-tauri/tauri.conf.json'));
    patcher.patchInfoPlist(path.join(rootDir, 'client/src-tauri/Info.ios.plist'));
    console.log(`\nBuild number ${buildNumber} applied.`);
  }
}

BuildNumberPatcher.run(process.argv.slice(2), path.resolve(__dirname, '../..'));
