import { db, RULE_CLEANUP_NOTICE_ID, type NoticeRecord, type RuleCleanupEntry } from '@/db/client';
import { parseSpec, withoutOwnedLink, withoutReferences, type Cleanup, type Removed, type RuleRecord } from '@/rules';
import type { PartRecord } from '@/types/part';

export type CleanupDecision = 'delete' | 'modify';
interface Named { id: number; name: string }
export interface CleanupResult { changed: Named[]; removed: Named[]; switchedOff: Named[] }

/** What a delete would do to every stored rule that parses: a rule that does not is left alone (planning names it). */
async function plan(removed: Removed, parts: readonly PartRecord[]): Promise<{ rule: RuleRecord; cleanup: Cleanup }[]> {
  const out: { rule: RuleRecord; cleanup: Cleanup }[] = [];
  for (const rule of await db.rules.toArray()) {
    const parsed = parseSpec(rule.spec);
    if (!parsed.ok) continue;
    // A dish's own link is cleaned by what it says; any other rule by what it matches.
    const link = rule.owner_component_id === undefined ? undefined : withoutOwnedLink(parsed.spec, rule.owner_component_id, removed, parts);
    out.push({ rule, cleanup: link ?? withoutReferences(parsed.spec, removed) });
  }
  return out;
}

const partsInOrder = async () => (await db.parts.toArray()).sort((a, b) => a.position - b.position);

/**
 * The rules `cleanRules` would stop to ask about (a rule that could then never be met, or lists nothing to pair
 * with). Reads only; run inside the same transaction as the delete, or before it.
 */
export async function previewCleanup(removed: Removed, parts?: readonly PartRecord[]): Promise<{ ruleId: number; name: string }[]> {
  const asks = (await plan(removed, parts ?? (await partsInOrder()))).filter((p) => p.cleanup.kind === 'ask');
  return asks.map((p) => ({ ruleId: p.rule.id, name: p.rule.name }));
}

/**
 * Rewrites or removes every stored rule that names what a delete takes away. Runs inside the delete's transaction
 * (which includes `db.rules`, `db.parts` and `db.notices`). A rule that would otherwise need an answer is deleted unless
 * `decisions` says `modify` for its id, which keeps it switched off with the references removed. Writes only rules that
 * change, and a `rule-cleanup` notice when any did. `parts` are the parts as the dishes' links were made over (default:
 * the stored ones; a part delete passes the parts from before it). `alsoRemove` are rule ids deleted outright.
 */
export async function cleanRules(
  removed: Removed,
  decisions: Record<number, CleanupDecision> = {},
  parts?: readonly PartRecord[],
  alsoRemove: readonly number[] = [],
): Promise<CleanupResult> {
  const result: CleanupResult = { changed: [], removed: [], switchedOff: [] };
  const entries: RuleCleanupEntry[] = [];
  for (const { rule, cleanup } of await plan(removed, parts ?? (await partsInOrder()))) {
    const named = { id: rule.id, name: rule.name };
    // A rule the caller already knows is left with nothing to be about (`alsoRemove`) goes, whatever cleaning would say.
    if (alsoRemove.includes(rule.id)) {
      await db.rules.delete(rule.id);
      result.removed.push(named);
      entries.push({ ...named, reason: 'removed' });
      continue;
    }
    if (cleanup.kind === 'same') continue;
    if (cleanup.kind === 'rewritten') {
      await db.rules.update(rule.id, { spec: cleanup.spec });
      result.changed.push(named);
      entries.push({ ...named, reason: 'rewritten' });
    } else if (cleanup.kind === 'ask' && decisions[rule.id] === 'modify') {
      await db.rules.update(rule.id, { spec: cleanup.spec, enabled: false });
      result.switchedOff.push(named);
      entries.push({ ...named, reason: 'switched off' });
    } else {
      await db.rules.delete(rule.id);
      result.removed.push(named);
      entries.push({ ...named, reason: 'removed' });
    }
  }
  if (entries.length > 0) await recordNotice(entries);
  return result;
}

/** Adds `entries` to the cleanup notice, shown again. A notice the person dismissed starts over rather than repeating old news. */
async function recordNotice(entries: RuleCleanupEntry[]): Promise<void> {
  const existing = await db.notices.get(RULE_CLEANUP_NOTICE_ID);
  const kept = existing && !existing.dismissed ? (existing.changed ?? []) : [];
  const notice: NoticeRecord = {
    id: RULE_CLEANUP_NOTICE_ID,
    kind: 'rule-cleanup',
    converted: 0,
    dropped: [],
    changed: [...kept, ...entries],
    created_at: new Date().toISOString(),
    dismissed: false,
  };
  await db.notices.put(notice);
}
