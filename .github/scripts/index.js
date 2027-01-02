// `node --test <folder>` loads the folder's index, so this file lists the tests.
require('./tests/build-ledger.test');
require('./tests/lib/encode-version.test');
require('./tests/secret-guard.test');
require('./tests/dry-run-guard.test');
require('./tests/release-lock.test');
require('./tests/link-ios-libraries.test');
require('./tests/msix-package.test');
require('./tests/opaque-png.test');
require('./tests/cargo-env.test');
