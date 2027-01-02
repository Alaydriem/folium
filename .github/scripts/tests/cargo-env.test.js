const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { CargoEnv } = require('../cargo-env');

const script = path.join(__dirname, '..', 'cargo-env.js');

const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cargo-env-'));

const run = (folder, name, value) =>
  execFileSync(process.execPath, [script, name], {
    env: { CARGO_HOME: folder, [name]: value },
    encoding: 'utf8',
  });

test('a config that is not there gets an env table, and no value is printed', () => {
  const folder = home();

  const said = run(folder, 'MADEUP_KEY', 'made-up-value\r\n');

  assert.strictEqual(
    fs.readFileSync(path.join(folder, 'config.toml'), 'utf8'),
    '[env]\nMADEUP_KEY = "made-up-value"\n',
  );
  assert.ok(!said.includes('made-up-value'), said);
});

test('what the config holds is kept, with one env table', () => {
  const text = ['[net]', 'retry = 2', '', '[env]', 'OTHER = "1"', '', '[term]', 'quiet = true', ''];

  const once = CargoEnv.merged(text.join('\n'), 'MADEUP_KEY', 'one');
  const twice = CargoEnv.merged(once, 'MADEUP_KEY', 'two');

  assert.strictEqual(
    twice,
    ['[net]', 'retry = 2', '', '[env]', 'MADEUP_KEY = "two"', 'OTHER = "1"', '', '[term]', 'quiet = true', ''].join('\n'),
  );
});

test('a value with a quote or a backslash stays one TOML string', () => {
  assert.strictEqual(
    CargoEnv.merged('', 'MADEUP_KEY', 'a"b\\c'),
    '[env]\nMADEUP_KEY = "a\\"b\\\\c"\n',
  );
});

test('the old file name is written when cargo would read it', () => {
  const folder = home();
  fs.writeFileSync(path.join(folder, 'config'), '[net]\nretry = 2\n');

  run(folder, 'MADEUP_KEY', 'made-up-value');

  assert.match(fs.readFileSync(path.join(folder, 'config'), 'utf8'), /MADEUP_KEY/);
  assert.ok(!fs.existsSync(path.join(folder, 'config.toml')));
});
