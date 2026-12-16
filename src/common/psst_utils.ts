// Copyright (c) 2026 The Brave Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this file,
// You can obtain one at https://mozilla.org/MPL/2.0/.

import { logger } from './logger'

export interface ModalSelectorData {
  selector: string,
  event: string
}

export interface Task {
  uid: string;
  url: string;
  description: string;
  modal_selectors: ModalSelectorData[] | undefined;
  selector: ModalSelectorData;
  /**
   * available_for_countries and unavailable_for_countries it is array of country codes
   * in the format of lowercase ISO 3166-1 alpha-2. Example: us, br, in.
   */
  available_for_countries: string[] | undefined;
  unavailable_for_countries: string[] | undefined;
  turn_off: boolean;
  error_description: string | undefined;
}

export enum PsstState {
  STARTED = 'started',
  COMPLETED = 'completed',
}

export interface PsstData {
  applied_tasks: Task[];
  current_task: Task | undefined;
  progress: number;
  start_url: string;
  state: PsstState;
  tasks_list: Task[];
  updated_at?: number;
}

export const PSST_STORAGE_KEY = 'psst'
/**
 * Maximum age of a `STARTED` flow before we treat it as broken.
 */
const PSST_STALE_MS = 40_000

export const loadPsstDataFromStorage = ():
    PsstData | undefined => {
  try {
    if (typeof sessionStorage === 'undefined') {
      logger.error('sessionStorage is not available.')
      return undefined
    }

    const stored = sessionStorage.getItem(PSST_STORAGE_KEY)
    if (!stored) {
      logger.info('No existing PsstData found in sessionStorage.')
      return undefined
    }

    const parsed = JSON.parse(stored)

    return {
      applied_tasks: parsed.applied_tasks ?? [],
      current_task: parsed.current_task ?? undefined,
      progress: parsed.progress ?? 0,
      start_url: parsed.start_url ?? '',
      state: parsed.state ?? PsstState.STARTED,
      tasks_list: parsed.tasks_list ?? [],
      updated_at: parsed.updated_at
    } as PsstData
  } catch (error) {
    logger.error('Failed to parse PsstData from sessionStorage:', error)
    return undefined
  }
}

/**
 * List of the allowed fallback pages
 */
const fallbackUrls: URL[] = [
  new URL('https://www.linkedin.com/mypreferences/page-not-found'),
]

/**
 * Checks whether the current page is one of the known fallback pages.
 *
 * @returns {boolean} `true` if the current page is a fallback page, `false`
 *     otherwise
 */
export const isFallbackPage =
    () => {
      return fallbackUrls.some(u => u.href === location.href)
    }

const isOnUrl =
    (urlToCheck: string | undefined) => {
      if (!urlToCheck) {
        return false
      }

      try {
        const url = new URL(urlToCheck)
        return (
          url.origin === location.origin &&
            url.pathname === location.pathname)
      } catch {
        return false
      }
    }

const isPsstObjectExpired =
    (psstObj: PsstData | undefined) => {
      if (!psstObj) {
        return true
      }
      // Broken-flow detection: an active run must be recent AND on the step
      // it was driven to. Otherwise it was interrupted, so restart from
      // scratch.
      const age = typeof psstObj.updated_at === 'number'
        ? Date.now() - psstObj.updated_at
        : NaN
      const isNotExpired = age >= 0 && age <= PSST_STALE_MS

      if (!isNotExpired) {
        logger.debug(`Detected the initial execution; expired:${
                !isNotExpired}`)
        return true
      }
      return false
    }

export const isOnExpectedLocation = (psstObj: PsstData | undefined): boolean => {
  const expected = psstObj?.current_task?.url || psstObj?.start_url || undefined

  logger.debug(`Expected step check isFallback:${
        isFallbackPage()} is on expected url: ${isOnUrl(expected)}`)

  if (!isFallbackPage() && psstObj) {
    return isOnUrl(expected)
  }

  return false
}

export const isInitialExecution =
    (psstObj: PsstData | undefined) => {
      if (!psstObj || isPsstObjectExpired(psstObj)) {
        return true
      }

      // Not an active run (completed, missing, or unknown state) → start
      // fresh flow.
      if (psstObj.state !== PsstState.STARTED) {
        return true
      }

      return false
    }

/**
 * Converts a legacy string selector (from a Task persisted before selectors
 * became `{selector, event}` objects) into the current ModalSelectorData
 * shape, so older in-progress runs stored in localStorage don't crash when
 * policy scripts access `.selector`/`.event`.
 */
export const normalizeModalSelector =
    (selector: ModalSelectorData | string | undefined): ModalSelectorData |
    undefined => {
      if (typeof selector === 'string') {
        return { selector, event: 'click' }
      }
      return selector
    }

export const moveCurrentTask =
    (psstObj: PsstData | undefined, errorMessage: string | undefined) => {
      if (!psstObj?.current_task) {
        return
      }

      const completedTask: Task = {
        uid: psstObj.current_task.uid,
        url: psstObj.current_task.url,
        description: psstObj.current_task.description,
        selector: psstObj.current_task.selector,
        turn_off: psstObj.current_task.turn_off,
        modal_selectors: psstObj.current_task.modal_selectors,
        available_for_countries: psstObj.current_task.available_for_countries,
        unavailable_for_countries: psstObj.current_task.unavailable_for_countries,
        error_description: errorMessage
      }

      psstObj.applied_tasks.push(completedTask)
    }

const getAvailableTasks = (psst: PsstData | undefined) => {
  return (psst?.tasks_list?.length ?? 0) + (psst?.current_task ? 1 : 0)
}

const getProcessedTasks = (psst: PsstData | undefined) => {
  return psst?.applied_tasks?.length ?? 0
}

export async function waitForElementWithRetry (
  selector: string, count: number = 16, timeout: number = 500) {
  let opened = false
  for (let retry = 0; retry < count && !opened; retry++) {
    try {
      await waitForElement(selector, timeout)
      opened = true
    } catch {
      logger.debug(
            `waitForElementWithRetry retry ${retry + 1}: element:${selector} not up yet, retrying`)
    }
  }
}

/**
 * Waits for an element matching the selector to appear in the DOM.
 * Uses MutationObserver for efficiency, falling back to a timeout if not found.
 *
 * @param selector - CSS selector string (e.g., '#modal-trigger')
 * @param timeout - Maximum time to wait in milliseconds (default: 5000)
 * @returns Promise resolving to the found HTMLElement
 * @throws Error if the element is not found within the timeout
 */
export async function waitForElement (
  selector: string,
  timeout: number = 5000
): Promise<HTMLElement> {
  return new Promise((resolve, reject) => {
    // Check immediately
    const element = document.querySelector<HTMLElement>(selector)
    if (element) {
      return resolve(element)
    }

    let timer: ReturnType<typeof setTimeout>
    const root = document.documentElement ?? document

    // If not found, set up an observer
    const observer = new MutationObserver((mutations, obs) => {
      const el = root.querySelector<HTMLElement>(selector)
      if (el) {
        obs.disconnect()
        clearTimeout(timer)
        resolve(el)
      }
    })

    observer.observe(root, {
      childList: true,
      subtree: true,
    })

    // Timeout fallback
    timer = setTimeout(() => {
      observer.disconnect()
      reject(new Error('The element not found within timeout'))
    }, timeout)
  })
}

/**
 * Waits for an element's attribute to reach an expected value.
 * Uses MutationObserver for efficiency, falling back to a timeout if not reached.
 *
 * @param element - the element to observe
 * @param attribute - attribute name to watch (e.g. 'aria-checked')
 * @param expectedValue - the value to wait for
 * @param timeout - Maximum time to wait in milliseconds (default: 2000)
 * @throws Error if the attribute does not reach expectedValue within the timeout
 */
export async function waitForAttributeValue (
  element: HTMLElement,
  attribute: string,
  expectedValue: string,
  timeout: number = 2000
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (element.getAttribute(attribute) === expectedValue) {
      return resolve()
    }

    const observer = new MutationObserver(() => {
      if (element.getAttribute(attribute) === expectedValue) {
        observer.disconnect()
        resolve()
      }
    })

    observer.observe(element, { attributes: true, attributeFilter: [attribute] })

    setTimeout(() => {
      observer.disconnect()
      reject(new Error(`Attribute "${attribute}" did not become "${expectedValue}" within ${timeout}ms`))
    }, timeout)
  })
}

export const calculateProgress = (psstObj: PsstData | undefined) => {
  const processed = Number(getProcessedTasks(psstObj)) || 0
  const available = Number(getAvailableTasks(psstObj)) || 0
  const total = processed + available

  return total === 0 ? 0 : Math.round((processed / total) * 100)
}

/**
 * Determines if a task is available for a specific country.
 *
 * Logic:
 * 1. If countryId is undefined (unknown country), default to true (do not restrict).
 * 2. If unavailable_for_countries is defined and contains the countryId, return false.
 * 3. If available_for_countries is defined:
 *    - If it contains the countryId, return true.
 *    - If it does NOT contain the countryId, return false.
 * 4. If available_for_countries is undefined, default to true (assuming open access).
 *
 * countryId and the country list entries come from independent sources (host-injected
 * params vs. task config), so comparisons are case- and whitespace-normalized.
 *
 * @param task The task to check
 * @param countryId The country ID to check against, or undefined if unknown
 * @returns boolean
 */
function normalizeCountryId (countryId: string): string {
  return countryId.trim().toUpperCase()
}

export function isTaskAvailableForCountry (
  task: Task,
  countryId: string | undefined
): boolean {
  // 1. Unknown country: don't restrict availability.
  if (countryId === undefined) {
    return true
  }

  const normalizedCountryId = normalizeCountryId(countryId)

  // 2. Check explicit blocklist (unavailable)
  if (task.unavailable_for_countries?.some(
    id => normalizeCountryId(id) === normalizedCountryId)) {
    return false
  }

  // 3. Check explicit allowlist (available)
  if (task.available_for_countries) {
    return task.available_for_countries.some(
      id => normalizeCountryId(id) === normalizedCountryId)
  }

  // 4. Default case: if no allowlist is defined and not blocked, it's available
  return true
}

// FIPS 180-4 round constants: the first 32 bits of the fractional parts of
// the cube roots of the first 64 primes.
const SHA256_K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]

function rotr (value: number, amount: number): number {
  return (value >>> amount) | (value << (32 - amount))
}

// Pure-JS SHA-256 (FIPS 180-4), used instead of Web Crypto's
// crypto.subtle.digest so hashing the user id can stay a synchronous call:
// getSHA()'s result is consumed inside UserScriptBase.getTasks(), whose
// return value becomes the injected script's completion value (see
// webpack.config.js) -- a Promise there can't be awaited by the host.
export function getSHA (userId: string): string {
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ])

  const message = new TextEncoder().encode(userId)
  const bitLength = message.length * 8

  const paddedLength = (((message.length + 8) >> 6) + 1) << 6
  const padded = new Uint8Array(paddedLength)
  padded.set(message)
  padded[message.length] = 0x80

  const view = new DataView(padded.buffer)
  view.setUint32(paddedLength - 4, bitLength >>> 0)
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000))

  const w = new Uint32Array(64)

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4)
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3)
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10)
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0
    }

    let a = H[0]!; let b = H[1]!; let c = H[2]!; let d = H[3]!
    let e = H[4]!; let f = H[5]!; let g = H[6]!; let h = H[7]!

    for (let i = 0; i < 64; i++) {
      const bigS1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + bigS1 + ch + SHA256_K[i]! + w[i]!) | 0
      const bigS0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (bigS0 + maj) | 0

      h = g
      g = f
      f = e
      e = (d + temp1) | 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) | 0
    }

    H[0] = H[0]! + a; H[1] = H[1]! + b; H[2] = H[2]! + c; H[3] = H[3]! + d
    H[4] = H[4]! + e; H[5] = H[5]! + f; H[6] = H[6]! + g; H[7] = H[7]! + h
  }

  return Array.from(H).map(word => word.toString(16).padStart(8, '0')).join('')
}
