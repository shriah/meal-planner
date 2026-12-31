import { useSyncExternalStore } from 'react'

// Small facts about this browser, kept in `localStorage`. They are not the planner's data, so they are not in Dexie, whose
// every table goes into the snapshot.

const CHANGED = 'food-planner:stored-value'

/** One value under one key. Reads as null when unset or when storage is blocked. */
export interface StoredValue<T> {
  readonly key: string
  read: () => T | null
  write: (value: T | null) => void
}

/** `parse` gives null for a text it does not know, such as one an older version of the app wrote. */
export function storedValue<T>(key: string, parse: (text: string) => T | null, format: (value: T) => string): StoredValue<T> {
  // React compares what it reads by identity, so an unchanged text gives the same value.
  let last: { text: string | null; value: T | null } = { text: null, value: null }
  return {
    key,
    read: () => {
      let text: string | null = null
      try {
        text = localStorage.getItem(key)
      } catch {
        // storage blocked: as if unset
      }
      if (text !== last.text) last = { text, value: text === null ? null : parse(text) }
      return last.value
    },
    write: (value) => {
      try {
        if (value === null) localStorage.removeItem(key)
        else localStorage.setItem(key, format(value))
      } catch {
        // storage blocked: nothing is remembered
      }
      window.dispatchEvent(new Event(CHANGED))
    },
  }
}

export const storedText = (key: string) => storedValue<string>(key, (text) => text, (value) => value)

/** Calls back when a stored value changes, in this tab or another. Returns the function that stops it. */
export function watchStoredValues(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGED, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function useStoredValue<T>(value: StoredValue<T>): T | null {
  return useSyncExternalStore(watchStoredValues, value.read, () => null)
}
