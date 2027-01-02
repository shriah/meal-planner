// Guided setup and the database: the library it asks about, which stored rules it may replace, and saving its answers.
import type { AppStateRecord } from '@/db/app-state';
import { CUISINES_WHEN_SKIPPED } from '@/cuisines';
import { addCuisines, type LibraryRows } from '@/cuisines/add-cuisines';
import { db } from '@/db/client';
import { sameSpec, type RuleRecord } from '@/rules';
import { LIBRARY_TABLES, readLibrary, storeLibrary } from '@/services/library-rows';
import { runPlanning } from '@/services/planning';
import { rememberStartingLibrary } from '@/services/starting-library';
import { setupLibrary } from '@/setup/library';
import { answersFor, CUISINE, PROTEINS, type Answers, type SetupLibrary } from '@/setup/questions';
import { setupRules, stepOfKey, type SetupRule } from '@/setup/rules';

export interface SetupState extends Pick<AppStateRecord, 'setup' | 'setup_answers'> {
  /** The stored library; read with the rest, so they never disagree. */
  stored: LibraryRows;
}

export async function getSetupState(): Promise<SetupState> {
  return db.transaction('r', LIBRARY_TABLES, async () => {
    const row = await db.app_state.get('app');
    return { setup: row?.setup, setup_answers: row?.setup_answers, stored: await readLibrary() };
  });
}

/** Whether setup is waiting to be answered or turned down. */
export const isSetupPending = async (): Promise<boolean> => (await db.app_state.get('app'))?.setup === 'pending';

/** Whether nothing was ever put in the library or planned, so what is written next is only what the app starts it with. */
const isUntouched = (stored: LibraryRows): boolean => stored.cuisines.length === 0 && stored.parts.length === 0 && stored.dishes.length === 0 && stored.rules.length === 0;

/**
 * Remembers that setup was turned down. Only a library waiting for it changes: closing a later run writes nothing. One
 * with no dishes yet is given those of the cuisines chosen so far, or of the starting one, and a rule for the diet
 * already answered. Without an answer that rule leaves out meat, fish and egg, and `vegetarian` says so.
 */
export async function skipSetup(chosen: readonly string[] = [], answers: Answers = {}): Promise<{ vegetarian: boolean }> {
  const done = await db.transaction('rw', LIBRARY_TABLES, async () => {
    if (!(await isSetupPending())) return { made: false, vegetarian: false };
    const stored = await readLibrary();
    const created_at = new Date().toISOString();
    if (stored.cuisines.length > 0) {
      await db.app_state.update('app', { setup: 'skipped' });
      return { made: false, vegetarian: false };
    }
    const next = addCuisines(stored, chosen.length ? chosen : CUISINES_WHEN_SKIPPED, created_at);
    await storeLibrary(stored, next);
    const lib = setupLibrary(next);
    const { diet, [PROTEINS]: proteins } = answersFor(lib, answers);
    const answered: Answers | undefined = diet && { diet, ...(proteins?.length && { [PROTEINS]: proteins }) };
    // Without a dish to leave out there is no diet to keep.
    const rules = lib.dishes.length === 0 ? [] : setupRules(lib, answered ?? { diet: ['veg'] });
    await db.rules.bulkAdd(rules.map((r) => ({ ...r, enabled: true, created_at })) as RuleRecord[]);
    await db.app_state.update('app', { setup: 'skipped', ...(answered && { setup_answers: Object.fromEntries(Object.entries(answered).map(([id, ids]) => [id, [...ids]])) }) });
    return { made: isUntouched(stored), vegetarian: !answered && rules.length > 0 };
  });
  if (done.made) await rememberStartingLibrary();
  return { vegetarian: done.vegetarian };
}

export interface SetupChanges {
  add: SetupRule[];
  /** Setup's own rules, not touched since, that the answers replace or no longer ask for. */
  remove: RuleRecord[];
  /** Setup's rules the person edited or switched off: they stay, and setup adds nothing under their keys. */
  kept: RuleRecord[];
}

/**
 * What saving `wanted` changes among the stored `rules`. Only a rule carrying a setup key that nobody edited and that is
 * still switched on is setup's to replace, and none of a skipped step's. Rules without a key are never changed; one that already says the same
 * is not added again.
 */
export function setupChanges(wanted: readonly SetupRule[], rules: readonly RuleRecord[], skipped: ReadonlySet<string> = new Set()): SetupChanges {
  const inPlay = (key: string) => {
    const step = stepOfKey(key);
    return step !== undefined && !skipped.has(step);
  };
  const mine = rules.filter((r) => r.setup_key !== undefined && inPlay(r.setup_key));
  const replaceable = mine.filter((r) => !r.setup_edited && r.enabled);
  const kept = mine.filter((r) => !replaceable.includes(r));
  const stays = new Set<RuleRecord>();
  const add = wanted.filter((w) => {
    if (!inPlay(w.setup_key) || kept.some((r) => r.setup_key === w.setup_key)) return false;
    const same = replaceable.find((r) => r.setup_key === w.setup_key && sameSpec(r.spec, w.spec));
    if (same) stays.add(same);
    return !same && !rules.some((r) => r.setup_key === undefined && r.owner_component_id === undefined && r.enabled && sameSpec(r.spec, w.spec));
  });
  return { add, remove: replaceable.filter((r) => !stays.has(r)), kept };
}

export interface SetupTrial {
  /** What a week planned with the answers would still break, once per rule. */
  broken: { ruleId?: number; name: string; reason: string }[];
}

/** Plans a week with the answers and the dishes of `cuisines` in place, writing nothing, and names the rules it could not keep. */
export async function trySetup(wanted: readonly SetupRule[], skipped: ReadonlySet<string>, cuisines: readonly string[] = []): Promise<SetupTrial> {
  const { stored } = await getSetupState();
  const { dishes, categories, parts, tagGroups, rules: before } = setupLibrary(stored, cuisines);
  const { add, remove } = setupChanges(wanted, before, skipped);
  const drafts = add.map((r, i): RuleRecord => ({ ...r, id: -1 - i, enabled: true, created_at: '' }));
  const rules = [...before.filter((r) => !remove.some((x) => x.id === r.id)), ...drafts];
  const outcome = await runPlanning({ library: [...dishes], categories: [...categories], parts: [...parts], tagGroups: [...tagGroups], rules }, { seed: 1 });
  const broken = new Map<string, SetupTrial['broken'][number]>();
  for (const p of outcome.problems) {
    if (p.level !== 'hard') continue;
    const name = rules.find((r) => r.id === p.ruleId)?.name ?? p.reason;
    broken.set(`${p.ruleId ?? p.reason}`, { ...(stored.rules.some((r) => r.id === p.ruleId) && { ruleId: p.ruleId }), name, reason: p.reason });
  }
  return { broken: [...broken.values()] };
}

const rowIds = (lib: Pick<SetupLibrary, 'parts' | 'categories' | 'dishes'>) => JSON.stringify([lib.parts, lib.categories, lib.dishes].map((rows) => rows.map((r) => [r.id, r.name])));

/**
 * Stores the dishes of `cuisines` and the rules the answers become, in place of setup's own from before, and remembers
 * the answers. `lib` is the library the answers are about, those dishes included; when the stored one has changed since,
 * the answers could name other rows, so nothing is written.
 */
export async function saveSetup(lib: SetupLibrary, answers: Answers, skipped: ReadonlySet<string> = new Set(), cuisines: readonly string[] = []): Promise<SetupChanges> {
  const checked = answersFor(lib, answers, answers, skipped);
  const wanted = setupRules(lib, checked);
  const { changes, made } = await db.transaction('rw', LIBRARY_TABLES, async () => {
    const stored = await readLibrary();
    const created_at = new Date().toISOString();
    const next = addCuisines(stored, cuisines, created_at);
    if (rowIds(next) !== rowIds(lib)) throw new Error('The library changed while setup was open.');
    await storeLibrary(stored, next);
    const changes = setupChanges(wanted, next.rules, skipped);
    await db.rules.bulkDelete(changes.remove.map((r) => r.id));
    await db.rules.bulkAdd(changes.add.map((r) => ({ ...r, enabled: true, created_at })) as RuleRecord[]);
    await db.app_state.update('app', {
      setup: 'done',
      // The cuisines are kept with the library itself.
      setup_answers: Object.fromEntries(Object.entries(checked).filter(([id]) => id !== CUISINE).map(([id, ids]) => [id, [...ids]])),
    });
    return { changes, made: isUntouched(stored) && next.dishes.length === 0 };
  });
  // Somebody who asked for an empty library has made nothing yet.
  if (made) await rememberStartingLibrary();
  return changes;
}
