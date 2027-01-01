import { db } from '@/db/client';
import type { RuleRecord } from '@/db/client';
import { cleanRules, previewCleanup, type CleanupDecision, type CleanupResult } from '@/services/rule-cleanup';
import { defaultRules, linkRule, sameSpec, ownedRuleNameOf, PLAIN_OWNED_SLOTS, ownedSlot, type LinkChange, type OwnedRule, type OwnedRuleChanges, type OwnedTemplate } from '@/rules';
import type { PartRecord } from '@/types/part';
import { capRules } from '@/rules/defaults';
import type { ComponentRecord } from '@/types/component';

// ─── Component CRUD ───────────────────────────────────────────────────────────

/** The stored parts in meal order; inside a transaction, `db.parts` must be one of its tables. */
const partsInOrder = async (): Promise<PartRecord[]> => (await db.parts.toArray()).sort((a, b) => a.position - b.position);

export async function getAllComponents(): Promise<ComponentRecord[]> {
  return db.components.toArray();
}

/** The dishes of one part. */
export async function getComponentsByPart(partId: number): Promise<ComponentRecord[]> {
  return db.components.where('part_id').equals(partId).toArray();
}

/** The fields given an `undefined` value left out, so a new row does not hold them. */
const defined = <T extends object>(record: T): T =>
  Object.fromEntries(Object.entries(record).filter(([, v]) => v !== undefined)) as T;

export async function addComponent(component: Omit<ComponentRecord, 'id'>): Promise<number> {
  const record = { ...component, created_at: component.created_at || new Date().toISOString() } as ComponentRecord;
  return (await db.components.add(defined(record))) as number;
}

export async function updateComponent(id: number, changes: Partial<ComponentRecord>): Promise<void> {
  await db.transaction('rw', db.components, db.rules, db.parts, async () => {
    await db.components.update(id, changes);
    if (changes.name !== undefined) {
      const name = changes.name;
      const parts = await partsInOrder();
      await db.rules.where('owner_component_id').equals(id).modify((rule) => {
        rule.name = ownedRuleNameOf(rule, parts, name);
      });
    }
  });
}

/** The rules deleting a dish would stop to ask about, not counting the rules the dish owns (they go with it). */
export async function previewDeleteComponent(id: number) {
  const owned = new Set(await db.rules.where('owner_component_id').equals(id).primaryKeys());
  return (await previewCleanup({ components: [id] })).filter((r) => !owned.has(r.ruleId));
}

/** Deleting a component also deletes the rules it owns; every other rule that names it is cleaned (`cleanRules`). */
export async function deleteComponent(id: number, decisions?: Record<number, CleanupDecision>): Promise<CleanupResult> {
  return db.transaction('rw', db.components, db.rules, db.parts, db.notices, async () => {
    await db.rules.where('owner_component_id').equals(id).delete();
    // Other dishes' links to this one lose it, and a link left with no dish is removed; a link waiting for this dish
    // loses it, and is removed when its list is left empty, so its condition never widens.
    const result = await cleanRules({ components: [id] }, decisions);
    await db.components.delete(id);
    return result;
  });
}

// ─── Owned rules (links, days, meals, never-auto) ─────────────────────────────

export type { LinkChange, OwnedRuleChanges };

export async function getOwnedRules(componentId?: number): Promise<RuleRecord[]> {
  const owned = db.rules.where('owner_component_id');
  return (componentId === undefined ? owned.above(0) : owned.equals(componentId)).toArray();
}

/** The rule a component owns in one slot; with several links in a slot, the oldest (lowest id). */
export async function getOwnedRule(componentId: number, template: OwnedTemplate): Promise<RuleRecord | undefined> {
  const parts = await partsInOrder();
  return (await getOwnedRules(componentId)).filter((r) => ownedSlot(r, parts) === template).sort((a, b) => a.id - b.id)[0];
}

/**
 * Add or update a component together with the rules it owns. An update writes only the fields `component` holds. Days,
 * meals and never-auto left out of `owned` are not touched; links change only as `links` says, each by its rule id.
 */
export async function saveComponent(
  id: number | undefined,
  component: Partial<Omit<ComponentRecord, 'id'>> & Pick<ComponentRecord, 'name'>,
  owned: OwnedRuleChanges = {},
  links: readonly LinkChange[] = [],
): Promise<number> {
  return db.transaction('rw', db.components, db.rules, db.parts, async () => {
    const componentId = id ?? ((await db.components.add(defined(component) as ComponentRecord)) as number);
    if (id !== undefined) await db.components.update(id, component);
    const existing = await getOwnedRules(componentId);
    const parts = await partsInOrder();
    const self = { id: componentId, name: component.name };
    const add = (rule: OwnedRule) => db.rules.add({ ...rule, enabled: true, created_at: new Date().toISOString() } as RuleRecord);
    for (const [template, build] of Object.entries(owned) as [keyof OwnedRuleChanges, OwnedRuleChanges[keyof OwnedRuleChanges]][]) {
      if (build === undefined || !PLAIN_OWNED_SLOTS.includes(template)) continue;
      const current = existing.find((r) => ownedSlot(r, parts) === template);
      if (build === null) {
        if (current) await db.rules.delete(current.id);
        continue;
      }
      const rule = build(self);
      if (current) await db.rules.update(current.id, rule);
      else await add(rule);
    }
    for (const change of links) {
      if (change.kind === 'add') {
        await add(linkRule(self, change.link, parts));
        continue;
      }
      // Only this dish's own rules are changed by id.
      if (!existing.some((r) => r.id === change.ruleId)) continue;
      if (change.kind === 'remove') await db.rules.delete(change.ruleId);
      // A link that is written is meant to be in force, so one that was switched off is switched on again.
      else await db.rules.update(change.ruleId, { ...linkRule(self, change.link, parts), enabled: true });
    }
    return componentId;
  });
}

// ─── Rule CRUD ────────────────────────────────────────────────────────────────

export async function getRules(): Promise<RuleRecord[]> {
  return db.rules.toArray();
}

export async function addRule(rule: Omit<RuleRecord, 'id'>): Promise<number> {
  return db.rules.add(rule as RuleRecord) as Promise<number>;
}

/**
 * A change a person made. A rule guided setup made is marked edited when its name or meaning really changed, so
 * setup never replaces it; a save that changed nothing does not mark it.
 */
export async function updateRule(id: number, changes: Partial<RuleRecord>): Promise<void> {
  await db.transaction('rw', db.rules, async () => {
    const stored = await db.rules.get(id);
    const edited = stored?.setup_key !== undefined
      && ((changes.name !== undefined && changes.name !== stored.name) || (changes.spec !== undefined && !sameSpec(changes.spec, stored.spec)));
    await db.rules.update(id, { ...changes, ...(edited && { setup_edited: true }) });
  });
}

export async function deleteRule(id: number): Promise<void> {
  await db.rules.delete(id);
}

/** Whether a stored rule is a per-meal limit on exactly this part, on or off, whatever its maximum. */
function limitsPartPerMeal(rule: RuleRecord, part: number): boolean {
  const spec = rule.spec as { template?: string; params?: { per?: string; match?: { field?: string; op?: string; value?: unknown } } };
  const m = spec.params?.match;
  return spec.template === 'limit' && spec.params?.per === 'meal' && m?.field === 'part' && m.op === 'eq' && m.value === part;
}

/**
 * Add back the default rules that are missing, by key. Defaults that are still stored, edited or
 * switched off, are left as they are. Also adds back the "At most one Curry/Subzi per meal" rule for a converted Curry or
 * Subzi part that has no per-meal limit rule at all (it was deleted); a cap that is switched off or edited is left alone.
 * Returns how many were added.
 */
export async function restoreDefaultRules(): Promise<number> {
  return db.transaction('rw', db.rules, db.parts, async () => {
    const rules = await db.rules.toArray();
    const have = new Set(rules.map((r) => r.default_key).filter(Boolean));
    // The defaults are about the stored parts, in meal order.
    const parts = (await db.parts.toArray()).sort((a, b) => a.position - b.position);
    const missing = defaultRules(parts).filter((r) => !have.has(r.default_key));
    // A cap rule is written per starting Curry, Subzi or Side part (found by `legacy`).
    const caps = parts.filter((p) => !rules.some((r) => limitsPartPerMeal(r, p.id))).flatMap((p) => capRules([p]));
    const created_at = new Date().toISOString();
    const add = [...missing, ...caps];
    await db.rules.bulkAdd(add.map((r) => ({ ...r, enabled: true, created_at })) as RuleRecord[]);
    return add.length;
  });
}
