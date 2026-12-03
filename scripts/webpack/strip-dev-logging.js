// Copyright (c) 2026 The Brave Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this file,
// You can obtain one at https://mozilla.org/MPL/2.0/.

// TypeScript custom transformer: compile-time removal of dev-only logging.
//
// In production builds, every `logger.<level>(...)` statement whose level is
// in DEV_ONLY_LEVELS is deleted from the emitted JS *before* the bundle is
// minified — the call, the message strings and any argument expressions
// (`JSON.stringify(state)` etc.) never reach the prod bundle. This is what
// replaced the old hand-written `if (__DEV__) logger.x(...)` guard at every
// call site: sources now just write `logger.debug(...)` plainly.
//
// Ops-level calls (`logger.info`/`warn`/`error`) are deliberately NOT stripped
// — they are real logs that ship and run in production too.
//
// Only the webpack (ts-loader) emit is affected: `npm run build` (tsc
// type-check) and vitest still see the real calls.

'use strict';

const ts = require('typescript');

// Levels removed from production bundles. Flip this set to change what ships:
// ops logging in prod is a product decision, not a build detail.
const DEV_ONLY_LEVELS = new Set(['debug', 'log']);

/** True for `logger.<level>(...)` call expressions. */
function isLoggerCall (node, levels) {
  if (!ts.isCallExpression(node)) return false;
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee)) return false;
  if (!ts.isIdentifier(callee.expression) || callee.expression.text !== 'logger') return false;
  return levels.has(callee.name.text);
}

/**
 * @param {Set<string>} [levels] levels to strip (defaults to DEV_ONLY_LEVELS)
 * @returns {ts.TransformerFactory<ts.SourceFile>}
 */
function createStripDevLogging (levels = DEV_ONLY_LEVELS) {
  return (context) => (sourceFile) => {
    function visit (node) {
      // Drop whole expression statements that are dev-only logger calls.
      // Only ExpressionStatement form is removed (a logger call whose return
      // value is *used* is kept; the logger returns void, so in practice all
      // call sites are statements).
      if (ts.isExpressionStatement(node) && isLoggerCall(node.expression, levels)) {
        return undefined;
      }
      return ts.visitEachChild(node, visit, context);
    }
    return ts.visitNode(sourceFile, visit);
  };
}

module.exports = { createStripDevLogging, DEV_ONLY_LEVELS };
