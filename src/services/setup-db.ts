// Guided setup and the database: which stored rules setup may replace, and saving its answers.
import type { AppStateRecord } from '@/db/app-state';
import { db } from '@/db/client';
import { sameSpec, type RuleRecord } from '@/rules';
import { loadPlanningInput, runPlanning } from '@/services/planning';
import { answersFor, type Answers, type SetupLibrary } from '@/setup/questions';
import { setupRules, stepOfKey, type SetupRule } from '@/setup/rules';

export type SetupState = Pick<AppStateRecord, 'setup' | 'setup_answers'>;

export async function getSetupState(): Promise<SetupState> {
  const row = await db.app_state.get('app');
  return { setup: row?.setup, setup_answers: row?.setup_answers };
}

/** Remembers that setup was turned down. Only a library waiting for it changes: closing a later run writes nothing. */
export async function skipSetup(): Promise<void> {
  await db.transaction('rw', db.app_state, async () => {
    if ((await db.app_state.get('app'))?.setup === 'pending') await db.app_state.update('app', { setup: 'skipped' });
  });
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

/** Plans a week with the answers in place, writing nothing, and names the rules it could not keep. */
export async function trySetup(wanted: readonly SetupRule[], skipped: ReadonlySet<string>): Promise<SetupTrial> {
  const input = await loadPlanningInput();
  const { add, remove } = setupChanges(wanted, input.rules, skipped);
  const drafts = add.map((r, i): RuleRecord => ({ ...r, id: -1 - i, enabled: true, created_at: '' }));
  const rules = [...input.rules.filter((r) => !remove.some((x) => x.id === r.id)), ...drafts];
  const outcome = await runPlanning({ ...input, rules }, { seed: 1 });
  const broken = new Map<string, SetupTrial['broken'][number]>();
  for (const p of outcome.problems) {
    if (p.level !== 'hard') continue;
    const name = rules.find((r) => r.id === p.ruleId)?.name ?? p.reason;
    broken.set(`${p.ruleId ?? p.reason}`, { ...(p.ruleId !== undefined && p.ruleId > 0 && { ruleId: p.ruleId }), name, reason: p.reason });
  }
  return { broken: [...broken.values()] };
}

/** Stores the rules the answers become, in place of setup's own from before, and remembers the answers. */
export async function saveSetup(lib: SetupLibrary, answers: Answers, skipped: ReadonlySet<string> = new Set()): Promise<SetupChanges> {
  const checked = answersFor(lib, answers, answers, skipped);
  const wanted = setupRules(lib, checked);
  return db.transaction('rw', db.rules, db.app_state, async () => {
    const changes = setupChanges(wanted, await db.rules.toArray(), skipped);
    const created_at = new Date().toISOString();
    await db.rules.bulkDelete(changes.remove.map((r) => r.id));
    await db.rules.bulkAdd(changes.add.map((r) => ({ ...r, enabled: true, created_at })) as RuleRecord[]);
    await db.app_state.update('app', {
      setup: 'done',
      setup_answers: Object.fromEntries(Object.entries(checked).map(([id, ids]) => [id, [...ids]])),
    });
    return changes;
  });
}
