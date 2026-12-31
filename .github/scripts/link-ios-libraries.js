#!/usr/bin/env node
// Usage: node link-ios-libraries.js
//
// Cargo gives Xcode one static library and does not say which system libraries it needs. The git
// library needs zlib and iconv. The Tauri settings take frameworks only, so both are written
// into the made project.yml, and the Xcode project is made from it again.
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

class IosLibraries {
  static LIBRARIES = ['libz.tbd', 'libiconv.tbd'];

  // A line of the template that is always there. The libraries go below it, with its indent.
  static BESIDE = /^([ \t]*)- sdk: UIKit\.framework[ \t]*\r?$/m;

  static add(spec) {
    const missing = IosLibraries.LIBRARIES.filter((name) => !spec.includes(`- sdk: ${name}`));
    if (missing.length === 0) return spec;
    if (!IosLibraries.BESIDE.test(spec)) {
      throw new Error('project.yml has no line "- sdk: UIKit.framework" to put the libraries below');
    }
    return spec.replace(
      IosLibraries.BESIDE,
      (line, indent) => [line, ...missing.map((name) => `${indent}- sdk: ${name}`)].join('\n'),
    );
  }

  static missingIn(project) {
    return IosLibraries.LIBRARIES.filter((name) => !project.includes(name));
  }

  static run(rootDir) {
    const apple = path.join(rootDir, 'client/src-tauri/gen/apple');
    const spec = path.join(apple, 'project.yml');
    fs.writeFileSync(spec, IosLibraries.add(fs.readFileSync(spec, 'utf8')));
    execFileSync('xcodegen', ['generate', '--spec', spec], { stdio: 'inherit' });

    const project = path.join(apple, 'folium.xcodeproj/project.pbxproj');
    const missing = IosLibraries.missingIn(fs.readFileSync(project, 'utf8'));
    if (missing.length > 0) {
      throw new Error(`the Xcode project does not link ${missing.join(' and ')}`);
    }
    console.log(`The Xcode project links ${IosLibraries.LIBRARIES.join(' and ')}`);
  }
}

if (require.main === module) IosLibraries.run(path.resolve(__dirname, '../..'));

module.exports = { IosLibraries };
