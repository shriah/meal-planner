import { beforeEach, describe, expect, it } from 'vitest';
import { all, is, oneOf } from '@/planner';
import { linkRule, type RuleRecord, type RuleSpecInput } from '@/rules';
import { db, RULE_CLEANUP_NOTICE_ID } from '@/db/client';
import { ensurePartsAndTagGroups } from '@/test/parts-store';
import { cleanRules, previewCleanup } from '@/services/rule-cleanup';
import type { PartRecord } from '@/types/part';

let parts: PartRecord[] = [];

const add = async (rule: Partial<RuleRecord> & { spec: RuleSpecInput }): Promise<number> =>
  (await db.rules.add({ name: 'rule', enabled: true, created_at: '', ...rule } as RuleRecord)) as number;
const run = <T,>(fn: () => Promise<T>) => db.transaction('rw', db.rules, db.parts, db.notices, fn);

beforeEach(async () => {
  parts = (await ensurePartsAndTagGroups()).parts.sort((a, b) => a.position - b.position);
  await Promise.all([db.rules.clear(), db.notices.clear()]);
});

describe('cleanRules', () => {
  it('rewrites a rule, keeping its id, name, enabled flag and default_key', async () => {
    const id = await add({ name: 'Mine', enabled: false, default_key: 'variety', spec: { template: 'exclude', params: { match: oneOf('id', [1, 2]) } } });
    const result = await run(() => cleanRules({ components: [2] }));
    const stored = await db.rules.get(id);
    expect(stored).toMatchObject({ id, name: 'Mine', enabled: false, default_key: 'variety' });
    expect((stored!.spec.params as { match: unknown }).match).toEqual(oneOf('id', [1]));
    expect(result).toEqual({ changed: [{ id, name: 'Mine' }], removed: [], switchedOff: [] });
  });

  it('removes a rule left doing nothing', async () => {
    const id = await add({ name: 'Gone', spec: { template: 'exclude', params: { match: is('id', 1) } } });
    const result = await run(() => cleanRules({ components: [1] }));
    expect(await db.rules.get(id)).toBeUndefined();
    expect(result.removed).toEqual([{ id, name: 'Gone' }]);
  });

  it('does not write a rule that does not change', async () => {
    const spec: RuleSpecInput = { template: 'exclude', params: { match: is('id', 1) } };
    const id = await add({ spec });
    const result = await run(() => cleanRules({ components: [2] }));
    expect((await db.rules.get(id))!.spec).toEqual(spec);
    expect(result).toEqual({ changed: [], removed: [], switchedOff: [] });
  });

  it('leaves a rule that does not parse alone', async () => {
    const spec = { template: 'exclude', params: { match: { field: 'id', op: 'eq', value: 'x' } } } as unknown as RuleSpecInput;
    const id = await add({ spec });
    const result = await run(() => cleanRules({ components: [1] }));
    expect((await db.rules.get(id))!.spec).toEqual(spec);
    expect(result.removed).toEqual([]);
  });

  it('cleans a disabled rule like an enabled one', async () => {
    const id = await add({ enabled: false, spec: { template: 'exclude', params: { match: is('id', 1) } } });
    await run(() => cleanRules({ components: [1] }));
    expect(await db.rules.get(id)).toBeUndefined();
  });

  it('cleans a dish\'s own link as the old delete code did: a dish left with none is deleted, not left forbidding the rest', async () => {
    const [base, curry] = parts;
    const link = linkRule({ id: 7, name: 'Idli' }, { mode: 'with', target: { part: curry.id, kind: 'dish' }, values: [5] }, parts);
    const id = await add({ ...link, spec: link.spec });
    await run(() => cleanRules({ components: [5] }));
    expect(await db.rules.get(id)).toBeUndefined();
    expect(base).toBeDefined();
  });

  it('uses the parts it is given for a link made over parts that are gone', async () => {
    const [base] = parts;
    const link = linkRule({ id: 7, name: 'Idli' }, { mode: 'with', target: { part: base.id, kind: 'category' }, values: [3] }, parts);
    const id = await add({ ...link, spec: link.spec });
    await db.parts.delete(base.id);
    await run(() => cleanRules({ parts: [base.id], categories: [3] }, undefined, parts));
    expect(await db.rules.get(id)).toBeUndefined();
  });

  describe('rules that ask', () => {
    const require: RuleSpecInput = { template: 'require', params: { match: all(is('id', 1)) } };

    it('previewCleanup lists exactly the rules that would ask', async () => {
      const ask = await add({ name: 'Needs it', spec: require });
      await add({ name: 'Plain', spec: { template: 'exclude', params: { match: is('id', 1) } } });
      expect(await run(() => previewCleanup({ components: [1] }))).toEqual([{ ruleId: ask, name: 'Needs it' }]);
      expect(await run(() => previewCleanup({ components: [2] }))).toEqual([]);
    });

    it('with no decision, or "delete", deletes it', async () => {
      const a = await add({ spec: require });
      const b = await add({ spec: require });
      await run(() => cleanRules({ components: [1] }, { [b]: 'delete' }));
      expect(await db.rules.get(a)).toBeUndefined();
      expect(await db.rules.get(b)).toBeUndefined();
    });

    it('"modify" keeps it switched off with the reference removed', async () => {
      const id = await add({ name: 'Needs it', spec: require });
      const result = await run(() => cleanRules({ components: [1] }, { [id]: 'modify' }));
      const stored = await db.rules.get(id);
      expect(stored).toMatchObject({ enabled: false, name: 'Needs it' });
      expect((stored!.spec.params as { match: unknown }).match).toEqual({ any: [] });
      expect(result).toEqual({ changed: [], removed: [], switchedOff: [{ id, name: 'Needs it' }] });
    });
  });

  describe('the notice', () => {
    const exclude = (n: number): RuleSpecInput => ({ template: 'exclude', params: { match: is('id', n) } });

    it('is written only when something changed', async () => {
      await add({ spec: exclude(1) });
      await run(() => cleanRules({ components: [2] }));
      expect(await db.notices.get(RULE_CLEANUP_NOTICE_ID)).toBeUndefined();
    });

    it('lists what changed, and accumulates across calls', async () => {
      const a = await add({ name: 'A', spec: exclude(1) });
      const b = await add({ name: 'B', spec: exclude(2) });
      await run(() => cleanRules({ components: [1] }));
      await run(() => cleanRules({ components: [2] }));
      const notice = await db.notices.get(RULE_CLEANUP_NOTICE_ID);
      expect(notice).toMatchObject({ kind: 'rule-cleanup', dismissed: false });
      expect(notice!.changed).toEqual([{ id: a, name: 'A', reason: 'removed' }, { id: b, name: 'B', reason: 'removed' }]);
    });

    it('is shown again by a later cleanup, with only the new entries', async () => {
      await add({ name: 'A', spec: exclude(1) });
      const b = await add({ name: 'B', spec: exclude(2) });
      await run(() => cleanRules({ components: [1] }));
      await db.notices.update(RULE_CLEANUP_NOTICE_ID, { dismissed: true });
      await run(() => cleanRules({ components: [2] }));
      const notice = await db.notices.get(RULE_CLEANUP_NOTICE_ID);
      expect(notice!.dismissed).toBe(false);
      expect(notice!.changed).toEqual([{ id: b, name: 'B', reason: 'removed' }]);
    });
  });
});
