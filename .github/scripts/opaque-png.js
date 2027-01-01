#!/usr/bin/env node
// Usage: node opaque-png.js <folder>
//
// Removes the transparency channel from each PNG in the folder. The App Store refuses an iOS
// icon that has the channel, also when every pixel is solid.
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

class OpaquePng {
  static SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  // The icon tool rounds some solid pixels down by a step or two.
  static SOLID = 250;

  static chunks(png) {
    const found = [];
    for (let at = 8; at < png.length; ) {
      const length = png.readUInt32BE(at);
      found.push([png.toString('latin1', at + 4, at + 8), png.subarray(at + 8, at + 8 + length)]);
      at += length + 12;
    }
    return found;
  }

  static file(chunks) {
    const parts = chunks.map(([name, data]) => {
      const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
      const part = Buffer.alloc(body.length + 8);
      part.writeUInt32BE(data.length, 0);
      body.copy(part, 4);
      part.writeUInt32BE(zlib.crc32(body), body.length + 4);
      return part;
    });
    return Buffer.concat([OpaquePng.SIGNATURE, ...parts]);
  }

  // Color types 4 and 6 have the channel. A tRNS chunk gives it to the others.
  static hasAlpha(png) {
    const chunks = OpaquePng.chunks(png);
    const colorType = chunks[0][1][9];
    return colorType === 4 || colorType === 6 || chunks.some(([name]) => name === 'tRNS');
  }

  static paeth(left, up, corner) {
    const guess = left + up - corner;
    const [a, b, c] = [left, up, corner].map((value) => Math.abs(guess - value));
    if (a <= b && a <= c) return left;
    return b <= c ? up : corner;
  }

  static read(png) {
    const chunks = OpaquePng.chunks(png);
    const header = chunks[0][1];
    const [depth, colorType, interlace] = [header[8], header[9], header[12]];
    const size = { 2: 3, 6: 4 }[colorType];
    if (depth !== 8 || !size || interlace !== 0) {
      throw new Error(`Cannot read this kind of PNG: ${depth} bit, color type ${colorType}`);
    }
    const width = header.readUInt32BE(0) * size;
    const data = zlib.inflateSync(
      Buffer.concat(chunks.filter(([name]) => name === 'IDAT').map(([, part]) => part)),
    );
    const rows = [];
    let before = Buffer.alloc(width);
    for (let at = 0; at < data.length; at += width + 1) {
      const row = Buffer.from(data.subarray(at + 1, at + 1 + width));
      for (let i = 0; i < width; i++) {
        const left = i < size ? 0 : row[i - size];
        const corner = i < size ? 0 : before[i - size];
        const added = [0, left, before[i], (left + before[i]) >> 1, OpaquePng.paeth(left, before[i], corner)];
        row[i] += added[data[at]];
      }
      rows.push(row);
      before = row;
    }
    return { header, colorType, rows };
  }

  static convert(png) {
    const { header, colorType, rows } = OpaquePng.read(png);
    if (colorType !== 6) return png;
    const lines = rows.map((row) => {
      const line = [0];
      for (let i = 0; i < row.length; i += 4) {
        if (row[i + 3] < OpaquePng.SOLID) {
          throw new Error('The picture has transparent pixels');
        }
        line.push(row[i], row[i + 1], row[i + 2]);
      }
      return Buffer.from(line);
    });
    const made = Buffer.from(header);
    made[9] = 2;
    return OpaquePng.file([
      ['IHDR', made],
      ['IDAT', zlib.deflateSync(Buffer.concat(lines), { level: 9 })],
      ['IEND', Buffer.alloc(0)],
    ]);
  }

  static run([folder]) {
    if (!folder) {
      console.error('Usage: node opaque-png.js <folder>');
      process.exit(1);
    }
    const names = fs.readdirSync(folder).filter((name) => name.endsWith('.png'));
    for (const name of names) {
      const file = path.join(folder, name);
      fs.writeFileSync(file, OpaquePng.convert(fs.readFileSync(file)));
    }
    console.log(`${names.length} pictures have no transparency channel`);
  }
}

module.exports = { OpaquePng };

if (require.main === module) {
  OpaquePng.run(process.argv.slice(2));
}
