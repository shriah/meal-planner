import { storedText } from '@/lib/stored-value'
import { fingerprint, type Tables } from './fingerprint'
import { takeSnapshot } from './snapshot'

// Whether this browser still holds only the library every new person starts with. Such a library is nobody's work, so an
// account's planner may replace it without asking.

const STARTING_LIBRARY = storedText('food-planner.starting-library')

/** Without the tables that record what was shown or answered rather than what was made. */
function work({ app_state: _state, notices: _notices, ...tables }: Tables): Tables {
  return tables
}

/** Call it right after a new library was given its starting data. */
export async function rememberStartingLibrary(): Promise<void> {
  try {
    STARTING_LIBRARY.write(await fingerprint(work((await takeSnapshot()).tables)))
  } catch {
    // Not remembered: signing in asks about a library that could have been replaced, which loses nothing.
  }
}

export async function isStartingLibrary(tables: Tables): Promise<boolean> {
  const starting = STARTING_LIBRARY.read()
  return starting !== null && starting === await fingerprint(work(tables))
}
