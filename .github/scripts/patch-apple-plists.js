#!/usr/bin/env node
// Usage:
//   node patch-apple-plists.js                     patches the default iOS plists
//   node patch-apple-plists.js --plist <path> ...  patches only the given files
//
// CFBundleShortVersionString is `version` in tauri.conf.json, and CFBundleVersion
// is `bundle.iOS.bundleVersion`.
'use strict';

const fs = require('fs');
const path = require('path');

class ApplePlistPatcher {
  constructor(shortVersion, bundleVersion) {
    this.shortVersion = shortVersion;
    this.bundleVersion = bundleVersion;
  }

  patch(filePath) {
    if (!fs.existsSync(filePath)) {
      console.log(`Skipping (not found): ${filePath}`);
      return;
    }

    const content = fs
      .readFileSync(filePath, 'utf8')
      .replace(/(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]*/, `$1${this.shortVersion}`)
      .replace(/(<key>CFBundleVersion<\/key>\s*<string>)[^<]*/, `$1${this.bundleVersion}`);

    fs.writeFileSync(filePath, content);
    console.log(`Patched: ${filePath}`);
    console.log(`  CFBundleShortVersionString = ${this.shortVersion}`);
    console.log(`  CFBundleVersion            = ${this.bundleVersion}`);
  }

  static fail(message) {
    console.error(message);
    process.exit(1);
  }

  static run(args, rootDir) {
    const confPath = path.join(rootDir, 'client/src-tauri/tauri.conf.json');
    if (!fs.existsSync(confPath)) ApplePlistPatcher.fail(`tauri.conf.json not found at: ${confPath}`);

    const conf = JSON.parse(fs.readFileSync(confPath, 'utf8'));
    if (!conf.version) ApplePlistPatcher.fail('No version found in tauri.conf.json');
    const bundleVersion = conf.bundle.iOS?.bundleVersion || conf.bundle.macOS?.bundleVersion;
    if (!bundleVersion) {
      ApplePlistPatcher.fail(
        'No bundleVersion found in tauri.conf.json (bundle.iOS.bundleVersion or bundle.macOS.bundleVersion)',
      );
    }

    console.log(`Apple plist patching from tauri.conf.json:`);
    console.log(`  CFBundleShortVersionString: ${conf.version}`);
    console.log(`  CFBundleVersion:            ${bundleVersion}`);
    console.log('');

    let paths = [
      path.join(rootDir, 'client/src-tauri/Info.ios.plist'),
      path.join(rootDir, 'client/src-tauri/gen/apple/folium_iOS/Info.plist'),
    ];
    const flag = args.indexOf('--plist');
    if (flag !== -1) {
      paths = args.slice(flag + 1);
      if (paths.length === 0) ApplePlistPatcher.fail('--plist requires at least one file path');
    }

    const patcher = new ApplePlistPatcher(conf.version, bundleVersion);
    for (const p of paths) patcher.patch(p);

    console.log('');
    console.log('Apple plist patching complete.');
  }
}

ApplePlistPatcher.run(process.argv.slice(2), path.resolve(__dirname, '../..'));
