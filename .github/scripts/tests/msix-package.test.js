'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { MsixPackage } = require('../msix-package');

test('the package version starts above 0 and leaves the last part to the Store', () => {
  assert.strictEqual(MsixPackage.version('0.1.0', '1002'), '1.1.1002.0');
});

test('a later version is a higher package version, also from a beta to its release', () => {
  const order = [
    ['0.1.0-beta.1', '1002'],
    ['0.1.0', '1003'],
    ['0.2.0', '1004'],
    ['1.0.0', '1005'],
  ].map(([version, build]) => MsixPackage.version(version, build).split('.').map(Number));
  const higher = (a, b) => {
    const at = a.findIndex((part, i) => part !== b[i]);
    return at >= 0 && b[at] > a[at];
  };
  for (let i = 1; i < order.length; i++) {
    assert.ok(higher(order[i - 1], order[i]), `${order[i - 1]} then ${order[i]}`);
  }
});

test('a build number that Windows cannot hold is refused', () => {
  for (const build of ['', '0', '65536', '12a', undefined]) {
    assert.throws(() => MsixPackage.version('0.1.0', build), /build number/);
  }
});

test('a version that is not a version is refused', () => {
  assert.throws(() => MsixPackage.version('next', '1002'), /version/);
});

test('a manifest without the place for the version is refused', () => {
  assert.throws(() => MsixPackage.manifest('<Package />', '1.1.1002.0'), /__VERSION_4PART__/);
});
