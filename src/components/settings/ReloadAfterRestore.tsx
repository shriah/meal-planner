'use client'

import { useEffect } from 'react'
import { listenForRestore } from '@/services/restored'

/** Reloads this tab when another tab restores a backup. Renders nothing. */
export function ReloadAfterRestore() {
  useEffect(() => listenForRestore(() => window.location.reload()), [])
  return null
}
