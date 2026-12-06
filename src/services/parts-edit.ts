import { db } from '@/db/client';
import { defaultRules } from '@/rules/defaults';
import { cleanRules, previewCleanup, type CleanupDecision, type CleanupResult } from '@/services/rule-cleanup';
import type { PartRecord } from '@/types/part';

const byPosition = (parts: readonly PartRecord[]) => [...parts].sort((a, b) => a.position - b.position);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function validName(name: string, parts: readonly PartRecord[], selfId?: number): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('A part needs a name');
  const lower = trimmed.toLowerCase();
  if (parts.some((p) => p.id !== selfId && p.name.trim().toLowerCase() === lower)) {
    throw new Error(`There is already a part called ${trimmed}`);
  }
  return trimmed;
}

/**
 * Makes the stock default rules follow a change of parts: a stored rule with a `default_key` whose `spec` is still
 * exactly the default over `before` gets the default over `after`. Edited rules are left alone, and only `spec` is
 * written. Returns how many rules were rewritten. Runs inside a transaction that includes `db.rules`.
 */
export async function syncStockDefaults(before: PartRecord[], after: PartRecord[]): Promise<number> {
  return (await syncStockDefaultsReport(before, after)).rewritten;
}

/** The part ids a stock default's match lists, or undefined when it lists none (a default not about parts). */
const listedParts = (spec: unknown): number[] | undefined => {
  const value = (spec as { params?: { match?: { field?: string; value?: unknown } } }).params?.match;
  return value?.field === 'part' && Array.isArray(value.value) ? (value.value as number[]) : undefined;
};

/**
 * `syncStockDefaults`, also saying which rules it rewrote from a list of parts to none: a default this change left with
 * no part to be about. A default that was already over no part is not among them.
 */
export async function syncStockDefaultsReport(before: PartRecord[], after: PartRecord[]): Promise<{ rewritten: number; emptied: number[] }> {
  const was = new Map(defaultRules(byPosition(before)).map((r) => [r.default_key, r.spec]));
  const now = new Map(defaultRules(byPosition(after)).map((r) => [r.default_key, r.spec]));
  let rewritten = 0;
  const emptied: number[] = [];
  for (const rule of await db.rules.toArray()) {
    const key = rule.default_key;
    if (!key || rule.id === undefined) continue;
    const stock = was.get(key);
    const next = now.get(key);
    if (!stock || !next || !same(rule.spec, stock) || same(stock, next)) continue;
    await db.rules.update(rule.id, { spec: next });
    rewritten++;
    if ((listedParts(stock)?.length ?? 0) > 0 && listedParts(next)?.length === 0) emptied.push(rule.id);
  }
  return { rewritten, emptied };
}

/**
 * Runs `edit` on the stored parts in one transaction; the stock defaults follow unless `sync` is false, and `afterSync`
 * then runs on the parts from before and after (still in the transaction).
 */
async function editParts<T = void>(
  edit: (parts: PartRecord[]) => Promise<PartRecord[] | void> | PartRecord[] | void,
  sync = true,
  afterSync?: (before: PartRecord[], after: PartRecord[], emptied: number[]) => Promise<T>,
): Promise<T | undefined> {
  return db.transaction('rw', db.parts, db.rules, db.categories, db.components, db.notices, async () => {
    const before = byPosition(await db.parts.toArray());
    const after = (await edit(before)) ?? before;
    const emptied = sync ? (await syncStockDefaultsReport(before, after)).emptied : [];
    return afterSync?.(before, after, emptied);
  });
}

/** Appends a part, varied, after the last one. */
export async function addPart(name: string): Promise<number> {
  let id = 0;
  await editParts(async (before) => {
    const trimmed = validName(name, before);
    const position = before.reduce((max, p) => Math.max(max, p.position), -1) + 1;
    const part = { name: trimmed, position, varied: true, created_at: new Date().toISOString() } as PartRecord;
    id = (await db.parts.add(part)) as number;
    return [...before, { ...part, id }];
  });
  return id;
}

export async function renamePart(id: number, name: string): Promise<void> {
  await editParts(async (before) => {
    if (!before.some((p) => p.id === id)) throw new Error('That part no longer exists');
    await db.parts.update(id, { name: validName(name, before, id) });
  }, false);
}

/** Moves a part to index `to` (clamped) and rewrites positions to 0..n-1. */
export async function movePart(id: number, to: number): Promise<void> {
  await editParts(async (before) => {
    const from = before.findIndex((p) => p.id === id);
    if (from < 0) throw new Error('That part no longer exists');
    const order = [...before];
    const [moved] = order.splice(from, 1);
    order.splice(Math.max(0, Math.min(order.length, to)), 0, moved);
    const after = order.map((p, position) => ({ ...p, position }));
    for (const p of after) if (p.position !== before.find((b) => b.id === p.id)!.position) await db.parts.update(p.id, { position: p.position });
    return after;
  });
}

export async function setPartVaried(id: number, varied: boolean): Promise<void> {
  await editParts(async (before) => {
    if (!before.some((p) => p.id === id)) throw new Error('That part no longer exists');
    await db.parts.update(id, { varied });
    return before.map((p) => (p.id === id ? { ...p, varied } : p));
  });
}

/**
 * Why a part can't be deleted, or undefined when it can: a part with dishes must be emptied first. Every part,
 * starting ones included, deletes under this one rule. The Parts manager shows the same message on the disabled
 * delete button.
 */
export function deleteRefusal(dishes: number): string | undefined {
  if (dishes > 0) return `Move or delete its ${dishes} ${dishes === 1 ? 'dish' : 'dishes'} first`;
  return undefined;
}

/** What a delete of a part takes away: the part and its categories. */
const removedWithPart = async (id: number) => ({ parts: [id], categories: (await db.categories.where('part_id').equals(id).primaryKeys()) as number[] });

/** The rules deleting a part would stop to ask about. */
export async function previewDeletePart(id: number) {
  return previewCleanup(await removedWithPart(id));
}

/**
 * Deletes a part with no dishes, and its categories. The stock defaults follow first, then every other rule that names
 * the part or its categories is cleaned (`cleanRules`: an edited default included), all in one transaction.
 */
export async function deletePart(id: number, decisions?: Record<number, CleanupDecision>): Promise<CleanupResult> {
  let removed: Awaited<ReturnType<typeof removedWithPart>> | undefined;
  const result = await editParts(async (before) => {
    const part = before.find((p) => p.id === id);
    if (!part) return;
    const refusal = deleteRefusal(await db.components.filter((c) => c.part_id === id).count());
    if (refusal) throw new Error(refusal);
    removed = await removedWithPart(id);
    await db.categories.where('part_id').equals(id).delete();
    await db.parts.delete(id);
    // Positions stay as they are (gaps are fine); only the order matters.
    return before.filter((p) => p.id !== id);
  }, true, (before, _after, emptied) => (removed ? cleanRules(removed, decisions, before, emptied) : Promise.resolve(undefined)));
  return result ?? { changed: [], removed: [], switchedOff: [] };
}
