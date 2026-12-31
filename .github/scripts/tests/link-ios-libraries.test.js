const test = require('node:test');
const assert = require('node:assert');
const { IosLibraries } = require('../link-ios-libraries');

const SPEC = [
  '    dependencies:',
  '      - framework: libapp.a',
  '        embed: false',
  '      - sdk: UIKit.framework',
  '      - sdk: WebKit.framework',
  '',
].join('\n');

test('the system libraries go into the list of the app, one time only', () => {
  const once = IosLibraries.add(SPEC);
  assert.ok(
    once.includes(
      [
        '      - sdk: UIKit.framework',
        '      - sdk: libz.tbd',
        '      - sdk: libiconv.tbd',
        '      - sdk: WebKit.framework',
      ].join('\n'),
    ),
  );
  assert.strictEqual(IosLibraries.add(once), once);
});

test('a project file with another form is refused, not left without the libraries', () => {
  assert.throws(() => IosLibraries.add('targets: {}\n'), /UIKit/);
});

test('a project that misses a library is named', () => {
  assert.deepStrictEqual(IosLibraries.missingIn('path = usr/lib/libz.tbd;'), ['libiconv.tbd']);
});
