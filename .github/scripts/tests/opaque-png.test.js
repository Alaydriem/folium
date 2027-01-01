'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { OpaquePng } = require('../opaque-png');

// A picture with 4 bytes for each pixel, one filter kind for each row.
function picture(width, rows) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(rows.length, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const data = Buffer.concat(rows.map(([filter, ...bytes]) => Buffer.from([filter, ...bytes])));
  return OpaquePng.file([
    ['IHDR', header],
    ['IDAT', zlib.deflateSync(data)],
    ['IEND', Buffer.alloc(0)],
  ]);
}

test('the transparency channel goes and the colors stay, for each kind of row filter', () => {
  const made = OpaquePng.convert(
    picture(2, [
      [0, 10, 20, 30, 255, 40, 50, 60, 254],
      [1, 10, 20, 30, 255, 1, 1, 1, 0],
      [2, 1, 1, 1, 0, 1, 1, 1, 0],
      [3, 10, 20, 30, 128, 0, 0, 0, 0],
      [4, 0, 0, 0, 0, 0, 0, 0, 0],
    ]),
  );
  const { colorType, rows } = OpaquePng.read(made);
  assert.strictEqual(colorType, 2);
  assert.deepStrictEqual(rows.map((row) => [...row]), [
    [10, 20, 30, 40, 50, 60],
    [10, 20, 30, 11, 21, 31],
    [11, 21, 31, 12, 22, 32],
    [15, 30, 45, 13, 26, 38],
    [15, 30, 45, 13, 26, 38],
  ]);
});

test('a picture that can be seen through is refused', () => {
  assert.throws(() => OpaquePng.convert(picture(1, [[0, 1, 2, 3, 100]])), /transparent/);
});

test('no iOS icon has a transparency channel, which the App Store refuses', () => {
  const folder = path.resolve(
    __dirname,
    '../../../client/src-tauri/icons/Assets.xcassets/AppIcon.appiconset',
  );
  const icons = fs.readdirSync(folder).filter((name) => name.endsWith('.png'));
  assert.ok(icons.length > 0);
  const bad = icons.filter((name) => OpaquePng.hasAlpha(fs.readFileSync(path.join(folder, name))));
  assert.deepStrictEqual(bad, []);
});
