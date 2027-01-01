import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Stage 5: no live code names a part or reads a removed dish field. The old vocabulary survives only where stored
// data or stored rules still speak it (upgrades, the seed, the rule schemas that must read rules saved before parts).
// A new file that names one fails here; add it to ALLOWED only with a reason a reviewer would accept.

const SRC = path.resolve(__dirname, '..');

/** A part name written as a string: 'base', "curry", 'subzi', 'extra'. */
const PART_NAME = /['"](base|curry|subzi|extra)['"]/;
/** A dish field removed in Dexie v28. */
const OLD_FIELD = /\b(componentType|base_category_id|extra_category_id|curry_category|base_type|extra_category|dietary_tags|protein_tag|regional_tags|occasion_tags)\b/;

/** The lines of `text` that name a part or an old field, as `line: text`. */
export function oldVocabularyHits(text: string): string[] {
  return text.split('\n').flatMap((line, i) => (PART_NAME.test(line) || OLD_FIELD.test(line) ? [`${i + 1}: ${line.trim()}`] : []));
}

/** Files allowed to use the old vocabulary, each with why. Per file, never a directory: a new file must earn its entry. */
const ALLOWED: Record<string, string> = {
  // Conversion, starting data and upgrades: they read data written in the old terms.
  'db/client.ts': 'Dexie upgrades up to v29 read old rows',
  'db/parts.ts': 'the four starting parts and tag groups, the old-to-new conversion tables, and areCurryTypes (the Curry part by its marker)',
  'db/old-dish.ts': 'the shape of a dish as stored before v28, read by the upgrade',
  'db/old-category.ts': 'CategoryKind: the kind a category carried before v29, read by the upgrades',
  'db/legacy-rules.ts': 'upgrade v19/v24 rewrites of stored rules',
  'db/legacy-v14.ts': 'upgrade v14 rewrite of stored rules',
  'db/rules-over-parts.ts': 'upgrade v27 maps stored rules from old fields to parts and tags',
  'db/plan-upgrade.ts': 'upgrade of stored plans and meals written by old slot',
  'db/seed-data.ts': 'the starting dishes are written in the old terms',
  'cuisines/indian.ts': 'puts those starting dishes in the terms of a cuisine, over the four starting parts',
  'cuisines/common.ts': 'the first part of the other cuisines is the starting part of the same marker',
  // Stored-rule vocabulary: rules saved before rules named parts are still read, shown and refused by name.
  'planner/matcher.ts': 'FIELDS and FieldValues read old-field conditions in stored rules',
  'planner/types.ts': 'ROLES and the part `legacy` key: the old types stored rules name',
  'rules/conditions.ts': 'OLD_CONDITION_FIELDS: old fields a stored condition may still name',
  'rules/describe.ts': 'describes stored rules that still name old fields',
  'rules/legacy-parts.ts': 'maps a stored rule type to the part carrying that legacy key; names the Curry part\'s categories as curry types',
  'rules/record.ts': 'OLD_DISH_FIELDS and TYPE_FIELDS: schema that still reads stored rules',
  'rules/templates.ts': 'a template reading the old `componentType` condition of stored rules',
  'rules/defaults.ts': 'stock default rules attach to the starting parts by their legacy key',
  'rules/test-parts.ts': 'the four starting parts as a rule-test fixture, keyed by legacy',
  'components/rules/editor/ConditionEditor.tsx': 'labels and options (the starting Base and Extras parts\' categories) for old fields in stored conditions',
  'components/rules/presets.ts': 'presets attach to the starting parts by their legacy key',
  'assistant/tools.ts': 'refusal lists naming the old fields the assistant must not write',
  'assistant/prompt.ts': 'tells the assistant never to use the old fields; keyword list',
  // The part `legacy` key: the starting parts' markers (a later stage removes them).
  'types/part.ts': 'ConvertedPartKey: the four starting parts\' legacy keys',
  // The rule-case library is written over the starting library and the old stored-rule forms.
  'rule-cases/library.ts': 'case library built on the starting parts',
  'rule-cases/seeded-library.ts': 'the seeded library the cases run on',
  'rule-cases/run.ts': 'harness slot setup over the starting parts',
  'rule-cases/types.ts': 'case types naming the starting parts',
  'rule-cases/expect.ts': 'expectations over the starting parts',
  'rule-cases/cases/comes-with.ts': 'cases over stored-rule forms and the starting parts',
  'rule-cases/cases/days-meals.ts': 'cases over stored-rule forms and the starting parts',
  'rule-cases/cases/extras.ts': 'cases over stored-rule forms and the starting parts',
  'rule-cases/cases/locks.ts': 'cases over the starting parts',
  'rule-cases/cases/pairings.ts': 'cases over the starting parts',
  'rule-cases/cases/uncapped.ts': 'cases over the starting parts',
};

const isTest = (rel: string) => /\.test\.tsx?$/.test(rel) || rel.startsWith('test/');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

const live = sourceFiles(SRC)
  .map((f) => path.relative(SRC, f).split(path.sep).join('/'))
  .filter((rel) => !isTest(rel));
const hitsByFile = new Map(live.map((rel) => [rel, oldVocabularyHits(readFileSync(path.join(SRC, rel), 'utf8'))] as const));

describe('no code names a part or a removed dish field', () => {
  it('finds a part name or an old field in a sample line', () => {
    expect(oldVocabularyHits("const p = parts.find((x) => x.name === 'curry');")).toHaveLength(1);
    expect(oldVocabularyHits('dish.componentType === x')).toHaveLength(1);
    expect(oldVocabularyHits('const { base_category_id } = dish;')).toHaveLength(1);
    expect(oldVocabularyHits('a\nb\nconst t = "subzi";')).toEqual(['3: const t = "subzi";']);
    expect(oldVocabularyHits('const base = 1; // a database of extras')).toEqual([]);
  });

  it('has no hit outside the listed files', () => {
    const offenders = live.filter((rel) => !(rel in ALLOWED) && hitsByFile.get(rel)!.length > 0);
    expect(offenders.map((rel) => `${rel}: ${hitsByFile.get(rel)![0]}`)).toEqual([]);
  });

  it('lists only files that still need their entry', () => {
    const stale = Object.keys(ALLOWED).filter((rel) => !live.includes(rel) || hitsByFile.get(rel)!.length === 0);
    expect(stale).toEqual([]);
  });
});
