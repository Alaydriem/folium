#!/usr/bin/env node
// Usage: node cargo-env.js <NAME>
//
// Writes the value of the environment variable NAME into the [env] table of the
// cargo config of this user. Cargo gives it to the build also when the program
// that starts cargo passes no environment on, as Xcode does. No value is printed.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

class CargoEnv {
  constructor(home) {
    this.home = home;
  }

  // CARGO_HOME, or the folder that cargo uses without it.
  static ofEnvironment(environment) {
    return new CargoEnv(environment.CARGO_HOME || path.join(os.homedir(), '.cargo'));
  }

  // Cargo reads `config` in place of `config.toml` when both are there.
  file() {
    const old = path.join(this.home, 'config');
    return fs.existsSync(old) ? old : path.join(this.home, 'config.toml');
  }

  set(name, value) {
    const file = this.file();
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    fs.mkdirSync(this.home, { recursive: true });
    fs.writeFileSync(file, CargoEnv.merged(text, name, value));
  }

  // The text with this one key in its one [env] table, and all else kept.
  static merged(text, name, value) {
    // A JSON string is also a TOML basic string.
    const line = `${name} = ${JSON.stringify(value)}`;
    const lines = text.split(/\r?\n/);
    if (lines[lines.length - 1] === '') lines.pop();
    const table = lines.findIndex((l) => /^\s*\[\s*env\s*\]\s*(#.*)?$/.test(l));
    if (table < 0) {
      if (lines.length > 0) lines.push('');
      lines.push('[env]', line);
    } else {
      let end = lines.findIndex((l, i) => i > table && /^\s*\[/.test(l));
      if (end < 0) end = lines.length;
      const own = new RegExp(`^\\s*${name}\\s*=`);
      const kept = lines.slice(table + 1, end).filter((l) => !own.test(l));
      lines.splice(table + 1, end - table - 1, line, ...kept);
    }
    return lines.join('\n') + '\n';
  }

  static run([name], environment) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(name || '')) {
      console.error('Usage: node cargo-env.js <NAME>');
      return 2;
    }
    // A secret is often stored with a line end after it.
    const value = (environment[name] || '').replace(/[\r\n]/g, '').trim();
    if (value === '') {
      console.log(`${name} has no value, so cargo gets none.`);
      return 0;
    }
    CargoEnv.ofEnvironment(environment).set(name, value);
    console.log(`${name} is set for cargo.`);
    return 0;
  }
}

module.exports = { CargoEnv };

if (require.main === module) {
  process.exitCode = CargoEnv.run(process.argv.slice(2), process.env);
}
