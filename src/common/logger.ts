// Copyright (c) 2026 The Brave Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this file,
// You can obtain one at https://mozilla.org/MPL/2.0/.

// Two-tier logger.
//
// Ops levels — `info`, `warn`, `error` — are REAL in every build: they ship
// in production bundles and run there. Write them bare:
//
//   logger.error('Failed to parse PsstData:', error);
//
// Dev-only levels — `debug`, `log` — print only in development builds. Write
// them bare too:
//
//   logger.debug('Extracted user name:', userNameFromSession);
//
// In production, the ts-loader transformer (scripts/webpack/strip-dev-logging.js,
// wired via getCustomTransformers in webpack.config.js) deletes dev-only calls
// from the emitted JavaScript entirely — the call, its message strings and any
// argument expressions (`JSON.stringify(...)` etc.) never reach the bundle.
// The `__DEV__` ternary below is only a belt-and-braces fallback for paths that
// bypass that transformer; `__DEV__` is injected by webpack's DefinePlugin as a
// compile-time literal so the noop branch is what survives in prod.
//
// Prod shipping is asserted in CI by scripts/check-prod-bundle.js: ops markers
// present, dev-only message strings absent.

type LogFn = (...args: unknown[]) => void

const noop: LogFn = () => {}

const LOG_PREFIX = '[PSST]'

// Ops levels: unconditional — these run in production too. Prefer passing
// values over pre-stringified blobs; the message strings themselves ship.
export const logger = {
  info: (...args: unknown[]) => console.info(LOG_PREFIX, ...args),
  warn: (...args: unknown[]) => console.warn(LOG_PREFIX, ...args),
  error: (...args: unknown[]) => console.error(LOG_PREFIX, ...args),
  // Dev-only levels: stripped at compile time in prod builds (see above);
  // the noop fallback covers any path that skips the webpack transformer.
  log: __DEV__ ? (...args: unknown[]) => console.log(LOG_PREFIX, ...args) : noop,
  debug: __DEV__ ? (...args: unknown[]) => console.debug(LOG_PREFIX, ...args) : noop,
}
