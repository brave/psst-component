// Copyright (c) 2026 The Brave Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this file,
// You can obtain one at https://mozilla.org/MPL/2.0/.

// Logger.
//
// Every level — `log`, `info`, `warn`, `error`, `debug` — is a real console
// call in BOTH development and production builds. Nothing about logging is
// stripped at build time. Keep that in mind at call sites: argument
// expressions (e.g. `JSON.stringify(bigObject)`) are evaluated in production
// too, so prefer passing values and let the console render them lazily.
//
//   logger.debug('Extracted user name:', userNameFromSession);

const LOG_PREFIX = '[PSST]'

export const logger = {
  log: (...args: unknown[]) => console.log(LOG_PREFIX, ...args),
  info: (...args: unknown[]) => console.info(LOG_PREFIX, ...args),
  warn: (...args: unknown[]) => console.warn(LOG_PREFIX, ...args),
  error: (...args: unknown[]) => console.error(LOG_PREFIX, ...args),
  debug: (...args: unknown[]) => console.debug(LOG_PREFIX, ...args),
}
