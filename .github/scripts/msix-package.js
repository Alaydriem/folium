#!/usr/bin/env node
// Usage: node msix-package.js <folium.exe> <version> <build number> <output.msix>
//
// Makes the unsigned package for the Microsoft Store. The Store signs it.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

class MsixPackage {
  static KITS = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';
  static VERSION_PLACE = '__VERSION_4PART__';
  static LOGOS = ['Square44x44Logo.png', 'Square150x150Logo.png', 'StoreLogo.png'];

  // The Store refuses a first part of 0 and keeps the last part for itself. The build number
  // rises with each build, so two packages never have the same version.
  static version(version, buildNumber) {
    const parts = /^(\d+)\.(\d+)\.\d+(?:[-+].*)?$/.exec(version);
    if (!parts) {
      throw new Error(`Not a version: ${version}`);
    }
    const build = /^\d+$/.test(buildNumber ?? '') ? Number(buildNumber) : 0;
    if (build < 1 || build > 65535) {
      throw new Error(`The build number must be from 1 to 65535: ${buildNumber}`);
    }
    return `${Number(parts[1]) + 1}.${parts[2]}.${build}.0`;
  }

  static manifest(template, version) {
    if (!template.includes(MsixPackage.VERSION_PLACE)) {
      throw new Error(`The manifest has no ${MsixPackage.VERSION_PLACE}`);
    }
    return template.replace(MsixPackage.VERSION_PLACE, version);
  }

  static makeAppx() {
    const found = fs
      .readdirSync(MsixPackage.KITS)
      .filter((name) => /^10\./.test(name))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((name) => path.join(MsixPackage.KITS, name, 'x64', 'makeappx.exe'))
      .filter((file) => fs.existsSync(file));
    if (found.length === 0) {
      throw new Error('makeappx.exe is not in the Windows SDK');
    }
    return found[found.length - 1];
  }

  static pack(program, version, output, tauriDir) {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'folium-msix-'));
    try {
      fs.mkdirSync(path.join(stage, 'Assets'));
      fs.copyFileSync(program, path.join(stage, 'folium.exe'));
      for (const logo of MsixPackage.LOGOS) {
        fs.copyFileSync(path.join(tauriDir, 'icons', logo), path.join(stage, 'Assets', logo));
      }
      const template = fs.readFileSync(path.join(tauriDir, 'msix', 'AppxManifest.xml'), 'utf8');
      fs.writeFileSync(path.join(stage, 'AppxManifest.xml'), MsixPackage.manifest(template, version));
      execFileSync(MsixPackage.makeAppx(), ['pack', '/d', stage, '/p', path.resolve(output), '/o'], {
        stdio: 'inherit',
      });
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }

  static run([program, version, buildNumber, output], rootDir) {
    if (!output) {
      console.error('Usage: node msix-package.js <folium.exe> <version> <build number> <output.msix>');
      process.exit(1);
    }
    const packageVersion = MsixPackage.version(version, buildNumber);
    MsixPackage.pack(program, packageVersion, output, path.join(rootDir, 'client/src-tauri'));
    console.log(`Made ${output} at version ${packageVersion} (from ${version}, build ${buildNumber})`);
  }
}

module.exports = { MsixPackage };

if (require.main === module) {
  MsixPackage.run(process.argv.slice(2), path.resolve(__dirname, '../..'));
}
