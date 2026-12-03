// Copyright (c) 2026 The Brave Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this file,
// You can obtain one at https://mozilla.org/MPL/2.0/.

// Prod-bundle hygiene check (runs as `postbundle:prod`).
//
// Two assertions about every production bundle under out/scripts/:
//   1. Ops-level logging ships: the '[PSST]' prefix must be present (the real
//      logger with info/warn/error survives the build).
//   2. Dev-only logging does not ship: message strings from dev-only
//      (`logger.debug`/`logger.log`) call sites must be absent — the
//      scripts/webpack/strip-dev-logging.js transformer removes those calls
//      (and their arguments) at compile time.
//
// Grepping the built artifact is the verification — not terser option names.

'use strict';

const fs = require('fs');
const path = require('path');

// Must appear in every prod bundle (ops-level logger is shipped).
const REQUIRED = ['[PSST]'];

// Must NOT appear in prod bundles. Keep in sync with dev-only (`debug`/`log`)
// message strings in src/; add one whenever you rely on stripping working.
const FORBIDDEN = [
  'Extracted user name from the session',
  'Handling unexpected step',
  'waitForElementWithRetry retry'
];

const OUT_DIR = path.resolve(__dirname, '..', 'out', 'scripts');

function collectBundles (dir) {
  const bundles = [];
  for (const website of fs.readdirSync(dir)) {
    const websiteDir = path.join(dir, website);
    if (!fs.statSync(websiteDir).isDirectory()) continue;
    for (const file of fs.readdirSync(websiteDir)) {
      if (file.endsWith('.js')) bundles.push(path.join(websiteDir, file));
    }
  }
  return bundles;
}

function main () {
  if (!fs.existsSync(OUT_DIR)) {
    console.error(`check-prod-bundle: no build output at ${OUT_DIR} — run 'npm run bundle:prod' first.`);
    process.exit(1);
  }
  const bundles = collectBundles(OUT_DIR);
  if (bundles.length === 0) {
    console.error('check-prod-bundle: no .js bundles found under', OUT_DIR);
    process.exit(1);
  }

  let failed = false;
  for (const bundle of bundles) {
    const text = fs.readFileSync(bundle, 'utf8');
    const rel = path.relative(path.resolve(__dirname, '..'), bundle);
    for (const needle of REQUIRED) {
      if (!text.includes(needle)) {
        console.error(`FAIL ${rel}: expected ops-level logging marker ${JSON.stringify(needle)} is MISSING.`);
        failed = true;
      }
    }
    for (const needle of FORBIDDEN) {
      if (text.includes(needle)) {
        console.error(`FAIL ${rel}: dev-only message ${JSON.stringify(needle)} SHIPPED to prod.`);
        failed = true;
      }
    }
    if (!failed) console.log(`OK   ${rel}`);
  }

  if (failed) {
    console.error('check-prod-bundle: prod logging hygiene violated (see FAIL lines above).');
    process.exit(1);
  }
  console.log(`check-prod-bundle: ${bundles.length} bundle(s) pass (ops logs ship, dev-only logs stripped).`);
}

main();
