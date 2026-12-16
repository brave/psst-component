// Copyright (c) 2026 The Brave Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this file,
// You can obtain one at https://mozilla.org/MPL/2.0/.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getSHA, isInitialExecution, isOnExpectedLocation, isTaskAvailableForCountry, loadPsstDataFromStorage, PSST_STORAGE_KEY, PsstState } from '../../src/common/psst_utils';
import type { Task } from '../../src/common/psst_utils';

const webCryptoSHA256 = async (input: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
};

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  uid: '1',
  url: 'https://example.com/settings',
  description: 'test task',
  modal_selectors: undefined,
  selector: { selector: '#toggle', event: 'click' },
  available_for_countries: undefined,
  unavailable_for_countries: undefined,
  turn_off: true,
  error_description: undefined,
  ...overrides
});

describe('isTaskAvailableForCountry', () => {
  it('is available when countryId is undefined, even for a restricted task', () => {
    const task = makeTask({
      available_for_countries: ['us'],
      unavailable_for_countries: ['DE']
    });

    expect(isTaskAvailableForCountry(task, undefined)).toBe(true);
  });

  it('is unavailable when the countryId is in unavailable_for_countries', () => {
    const task = makeTask({ unavailable_for_countries: ['us'] });

    expect(isTaskAvailableForCountry(task, 'us')).toBe(false);
  });

  it('is available when the countryId is not in unavailable_for_countries', () => {
    const task = makeTask({ unavailable_for_countries: ['DE'] });

    expect(isTaskAvailableForCountry(task, 'us')).toBe(true);
  });

  it('is available when the countryId is in available_for_countries', () => {
    const task = makeTask({ available_for_countries: ['us'] });

    expect(isTaskAvailableForCountry(task, 'us')).toBe(true);
  });

  it('is unavailable when the countryId is not in available_for_countries', () => {
    const task = makeTask({ available_for_countries: ['DE'] });

    expect(isTaskAvailableForCountry(task, 'us')).toBe(false);
  });

  it('is available when neither available_for_countries nor unavailable_for_countries is set', () => {
    const task = makeTask();

    expect(isTaskAvailableForCountry(task, 'us')).toBe(true);
  });

  it('matches unavailable_for_countries regardless of countryId casing', () => {
    const task = makeTask({ unavailable_for_countries: ['us'] });

    expect(isTaskAvailableForCountry(task, 'US')).toBe(false);
  });

  it('matches available_for_countries regardless of list entry casing', () => {
    const task = makeTask({ available_for_countries: ['US'] });

    expect(isTaskAvailableForCountry(task, 'us')).toBe(true);
  });

  it('ignores surrounding whitespace when matching countryId', () => {
    const task = makeTask({ available_for_countries: ['us'] });

    expect(isTaskAvailableForCountry(task, ' us ')).toBe(true);
  });
});

describe('isInitialExecution', () => {
  // jsdom's default test URL (see vitest.config.ts jsdom environment).
  const CURRENT_URL = window.location.href;

  const storeStartedFlow = (overrides: Record<string, unknown> = {}) => {
    sessionStorage.setItem(PSST_STORAGE_KEY, JSON.stringify({
      state: PsstState.STARTED,
      updated_at: Date.now(),
      start_url: CURRENT_URL,
      ...overrides
    }));
  };

  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('returns false for a recent STARTED flow', () => {
    storeStartedFlow();

    expect(isInitialExecution(loadPsstDataFromStorage())).toBe(false);
  });

  it('returns false when the stored flow is recent', () => {
    // Well within the staleness window.
    storeStartedFlow({ updated_at: Date.now() - 1_000 });

    expect(isInitialExecution(loadPsstDataFromStorage())).toBe(false);
  });

  it('returns false regardless of the current page, as location is tracked by unexpected_step', () => {
    // Location no longer influences initial_execution: a flow that was
    // redirected elsewhere stays non-initial (yet flagged as unexpected_step
    // by isOnExpectedLocation) until it goes stale.
    storeStartedFlow({
      start_url: new URL('/original-settings-page', CURRENT_URL).toString(),
      current_task: makeTask({ url: new URL('/task-step', CURRENT_URL).toString() })
    });

    expect(isInitialExecution(loadPsstDataFromStorage())).toBe(false);
  });

  it('returns true when the stored flow has expired', () => {
    // Well beyond the staleness window, regardless of its exact value.
    storeStartedFlow({ updated_at: Date.now() - 60_000 });

    expect(isInitialExecution(loadPsstDataFromStorage())).toBe(true);
  });

  it('returns true when updated_at is in the future', () => {
    // A future timestamp must not be treated as fresh indefinitely.
    storeStartedFlow({ updated_at: Date.now() + 60_000 });

    expect(isInitialExecution(loadPsstDataFromStorage())).toBe(true);
  });

  it('returns true when updated_at is missing', () => {
    const { updated_at, ...withoutUpdatedAt } = { updated_at: Date.now(), state: PsstState.STARTED, start_url: CURRENT_URL };
    sessionStorage.setItem(PSST_STORAGE_KEY, JSON.stringify(withoutUpdatedAt));

    expect(isInitialExecution(loadPsstDataFromStorage())).toBe(true);
  });

  it('returns true when no flow is stored', () => {
    expect(isInitialExecution(loadPsstDataFromStorage())).toBe(true);
  });

  it('returns true when the stored state is not STARTED', () => {
    storeStartedFlow({ state: PsstState.COMPLETED });

    expect(isInitialExecution(loadPsstDataFromStorage())).toBe(true);
  });
});

describe('isOnExpectedLocation', () => {
  // jsdom's default test URL (see vitest.config.ts jsdom environment).
  const CURRENT_URL = window.location.href;

  const storeStartedFlow = (overrides: Record<string, unknown> = {}) => {
    sessionStorage.setItem(PSST_STORAGE_KEY, JSON.stringify({
      state: PsstState.STARTED,
      updated_at: Date.now(),
      start_url: CURRENT_URL,
      ...overrides
    }));
  };

  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('returns true when the stored flow is on its expected start_url', () => {
    storeStartedFlow();

    expect(isOnExpectedLocation(loadPsstDataFromStorage())).toBe(true);
  });

  it('returns true when current_task.url matches the current page even though start_url points elsewhere', () => {
    storeStartedFlow({
      start_url: 'https://example.com/unrelated-start-page',
      current_task: makeTask({ url: CURRENT_URL })
    });

    expect(isOnExpectedLocation(loadPsstDataFromStorage())).toBe(true);
  });

  it('returns false when current_task.url points elsewhere even though start_url matches', () => {
    // current_task takes precedence over a matching start_url: the flow has
    // moved past its start page, so being back there is the wrong step.
    storeStartedFlow({
      start_url: CURRENT_URL,
      current_task: makeTask({ url: 'https://example.com/some-other-step' })
    });

    expect(isOnExpectedLocation(loadPsstDataFromStorage())).toBe(false);
  });

  it('returns false when only the pathname differs even though the origin matches', () => {
    storeStartedFlow({ start_url: new URL('/other-page', CURRENT_URL).toString() });

    expect(isOnExpectedLocation(loadPsstDataFromStorage())).toBe(false);
  });

  it('returns false when the stored origin differs from the current page', () => {
    storeStartedFlow({ start_url: 'https://malicious.example/' });

    expect(isOnExpectedLocation(loadPsstDataFromStorage())).toBe(false);
  });

  it('returns false when neither current_task.url nor start_url is set', () => {
    storeStartedFlow({ start_url: '' });

    expect(isOnExpectedLocation(loadPsstDataFromStorage())).toBe(false);
  });

  it('returns false when redirected to an unrelated same-origin page while a task is active', () => {
    storeStartedFlow({
      start_url: new URL('/original-settings-page', CURRENT_URL).toString(),
      current_task: makeTask({ url: new URL('/task-step', CURRENT_URL).toString() })
    });

    expect(isOnExpectedLocation(loadPsstDataFromStorage())).toBe(false);
  });

  it('returns false when a redirect takes us to a different origin even with an active task', () => {
    // Neither stored url matches the current page: start_url is also on a
    // foreign origin, so the "either url matches" rule cannot rescue it.
    storeStartedFlow({
      start_url: 'https://other-origin.example/original-start-page',
      current_task: makeTask({ url: 'https://malicious.example/task-step' })
    });

    expect(isOnExpectedLocation(loadPsstDataFromStorage())).toBe(false);
  });

  it('returns false when no flow is stored', () => {
    expect(isOnExpectedLocation(loadPsstDataFromStorage())).toBe(false);
  });
});

describe('getSHA', () => {
  it.each([
    '',
    'a',
    'abc',
    'user-123',
    'The quick brown fox jumps over the lazy dog',
    '🙂 emoji and ünïcödé',
    'x'.repeat(1000),
  ])('matches Web Crypto SHA-256 for %j', async (input) => {
    expect(getSHA(input)).toBe(await webCryptoSHA256(input));
  });

  it('produces a 64-character lowercase hex digest', () => {
    expect(getSHA('user-123')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is deterministic for the same input', () => {
    expect(getSHA('user-123')).toBe(getSHA('user-123'));
  });

  it('produces different digests for different inputs', () => {
    expect(getSHA('user-123')).not.toBe(getSHA('user-124'));
  });
});
