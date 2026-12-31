'use client'

import { useSyncExternalStore } from 'react'
import { clearApiKey, getApiKey } from './key-store'

// Whether the assistant is switched on, kept in localStorage only. Every access tolerates blocked storage.
const STORAGE_KEY = 'food-planner.assistant'

const listeners = new Set<() => void>()

/** Off until switched on. With no choice stored it is on only for someone who already gave it a key. */
export function isAssistantOn(): boolean {
  try {
    const choice = localStorage.getItem(STORAGE_KEY)
    return choice === null ? getApiKey() !== null : choice === 'on'
  } catch {
    return false
  }
}

export function setAssistantOn(on: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // storage blocked: nothing to do
  }
  listeners.forEach((listener) => listener())
}

/** Removes the key and nothing else: an assistant that was on only because of its key stays on, asking for a new one. */
export function removeKey(): void {
  const on = isAssistantOn()
  clearApiKey()
  setAssistantOn(on)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  // Another tab changed it.
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function useAssistantOn(): boolean {
  return useSyncExternalStore(subscribe, isAssistantOn, () => false)
}

export function useHasKey(): boolean {
  return useSyncExternalStore(subscribe, () => getApiKey() !== null, () => false)
}
