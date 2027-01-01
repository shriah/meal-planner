import type { EntityTable, Transaction } from 'dexie';
import { VersionedDexie } from './versioned-dexie';
import { resolveSeededCurryCompatibilityIds, type SeedCategoryLookup } from '@/db/seed-data';
import type { CategoryRecord } from '@/types/category';
import type { CategoryKind, OldCategory } from './old-category';
import { CURRY_CATEGORIES, type ComponentRecord, type CurryCategory } from '@/types/component';
import { OLD_DISH_KEYS, type BaseType, type OldDish } from './old-dish';
import type { ConvertedPartKey } from '@/types/part';
import type { LegacyPreferencesRecord } from '@/types/preferences';
import type { DishLocks, WeeklyPlan } from '@/types/plan';
import { getISOWeekStart } from '@/services/week-utils';
import { upgradeLocks, upgradeSlot, type LegacyWeeklyPlan } from './plan-upgrade';
import type { PartRecord } from '@/types/part';
import type { TagGroupRecord } from '@/types/tags';
import type { AppStateRecord } from '@/db/app-state';
import type { IngredientRecord, ShoppingListRecord } from '@/types/ingredient';
import { STARTER_INGREDIENTS, withStarterIngredients } from '@/db/starter-ingredients';
import {
  CONVERTED_PARTS, CONVERTED_TAG_GROUPS, CONVERTED_TAG_GROUP_KEYS, convertDish, convertLibrary, convertedValueIds, offListDishNames, tagValueIds, withoutCategoryKind, withoutOldFields,
  withTagValues, type ConvertLookup, type TagValueGroups,
} from './parts';
import { duplicateIds, remapSlots } from './dedupe';
import { is, isLeaf, type Matcher } from '@/planner';
import type { RuleRecord } from '@/rules';
import { convertLegacyRule, type ConvertedRule, type DroppedRule } from './legacy-v14';
import { convertRuleSpec, convertTagFields, curryTypesNamed, offListRuleNames, type TagGroupIds, type TagValueIds } from './rules-over-parts';
import {
  capRules, curryClashRule, dayRule, defaultKeyForName, defaultRules, exclusionRule, legacyOccasionDays, linkRule, ownedSlot, pairingCategories, pairingRule,
  readLink, strengthOf, DEFAULT_EXTRA_LIMITS, LEGACY_CALENDAR_TAGS, remapSpec, type IdMaps, type LegacyRuleRecord } from './legacy-rules';

export type { RuleRecord };

/** What a delete did to one rule: `rewritten` (references removed), `removed`, or `switched off` (kept, disabled). */
export interface RuleCleanupEntry { id: number; name: string; reason: 'rewritten' | 'removed' | 'switched off' }

/** One-time messages for the user, e.g. which old rules could not be converted, or which rules a delete cleaned. */
export interface NoticeRecord {
  id: string;
  kind: 'rule-migration' | 'rule-cleanup';
  converted: number;
  dropped: DroppedRule[];
  /** `rule-cleanup` only: the rules deletes have changed since the notice was last dismissed. */
  changed?: RuleCleanupEntry[];
  created_at: string;
  dismissed: boolean;
}

export interface SavedPlanRecord {
  id: number;
  week_start: string;
  slots: WeeklyPlan;
  locks: DishLocks;
  created_at: string;
}

/** The plan of the week it was last saved in, as stored before v32: since then every week is one saved plan. */
interface ActivePlanRecord {
  id: 'current';
  plan: WeeklyPlan;
  locks: DishLocks;
  updated_at: string;
}

// Plans as stored before v25: legacy meals, locks by role (`monday-lunch-curry`).
type LegacySavedPlanRecord = Omit<SavedPlanRecord, 'slots' | 'locks'> & { slots: LegacyWeeklyPlan; locks?: Record<string, boolean> };
type LegacyActivePlanRecord = Omit<ActivePlanRecord, 'plan' | 'locks'> & { plan: LegacyWeeklyPlan; locks?: Record<string, boolean> };

// Saved meals as stored before v26: one base, an optional curry and subzi, extras in `meal_extras`.
type LegacyMealExtra = { meal_id: number; component_id: number };
type LegacyMealRecord = { id: number; name?: string; base_id: number; curry_id?: number; subzi_id?: number; created_at: string };

export interface CategorySeedInput {
  kind: CategoryKind;
  name: string;
}

// Pre-insert shapes: the migration fixture is plain data that has not been assigned ids by Dexie yet.
// Before v15, components carried their own compatibility lists.
type LegacyComponent = Omit<OldDish, 'id' | 'occasion_tags'> & {
  /** Before v16 these included calendar tags (`everyday`, `weekday`, `weekend`, `monday` …). */
  occasion_tags?: string[];
  compatible_base_category_ids?: number[];
  compatible_base_types?: BaseType[];
  incompatible_curry_categories?: string[];
};
export interface LegacyCategoryMigrationFixture {
  components: LegacyComponent[];
}

type CategoryLookup = Record<Exclude<CategoryKind, 'curry'>, Map<string, number>>;

const BUILT_IN_CATEGORY_SEEDS: CategorySeedInput[] = [
  { kind: 'base', name: 'rice-based' },
  { kind: 'base', name: 'bread-based' },
  { kind: 'base', name: 'other' },
  { kind: 'extra', name: 'liquid' },
  { kind: 'extra', name: 'crunchy' },
  { kind: 'extra', name: 'condiment' },
  { kind: 'extra', name: 'dairy' },
  { kind: 'extra', name: 'sweet' },
];

const db = new VersionedDexie('FoodPlannerDB') as VersionedDexie & {
  categories: EntityTable<CategoryRecord, 'id'>;
  components: EntityTable<ComponentRecord, 'id'>;
  rules: EntityTable<RuleRecord, 'id'>;
  saved_plans: EntityTable<SavedPlanRecord, 'id'>;
  preferences: EntityTable<LegacyPreferencesRecord, 'id'>;
  notices: EntityTable<NoticeRecord, 'id'>;
  parts: EntityTable<PartRecord, 'id'>;
  tag_groups: EntityTable<TagGroupRecord, 'id'>;
  app_state: EntityTable<AppStateRecord, 'id'>;
  ingredients: EntityTable<IngredientRecord, 'key'>;
  shopping_lists: EntityTable<ShoppingListRecord, 'week_start'>;
};

db.version(1).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, is_active',
  saved_plans: '++id',
  preferences: 'id',
});

db.version(2).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id',
  preferences: 'id',
}).upgrade((tx) => {
  return tx.table('rules').toCollection().modify((rule) => {
    if ('is_active' in rule) {
      rule.enabled = rule.is_active;
      delete rule.is_active;
    }
    if ('text' in rule && !('name' in rule)) {
      rule.name = rule.text;
      delete rule.text;
    }
  });
});

db.version(3).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id',
  preferences: 'id',
  active_plan: 'id',
});

db.version(4).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
});

export function migrateCompiledFilter(cf: unknown): unknown {
  if (!cf || typeof cf !== 'object' || !('type' in cf)) return cf;
  const record = cf as Record<string, unknown>;

  if (record.type === 'day-filter') {
    return {
      type: 'scheduling-rule',
      effect: 'filter-pool',
      days: record.days,
      slots: record.slots ?? null,
      match: { mode: 'tag', filter: record.filter },
    };
  }

  if (record.type === 'require-component') {
    return {
      type: 'scheduling-rule',
      effect: 'require-one',
      days: record.days,
      slots: record.slots ?? null,
      match: { mode: 'component', component_id: record.component_id },
    };
  }

  return cf;
}

db.version(5).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
}).upgrade((tx) => {
  return tx.table('rules').toCollection().modify((rule) => {
    rule.compiled_filter = migrateCompiledFilter(rule.compiled_filter);
  });
});

db.version(6).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
});

db.version(7).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
}).upgrade(async (tx) => {
  const prefsTable = tx.table('preferences');
  const rulesTable = tx.table('rules');
  const componentsTable = tx.table('components');

  const prefs = await prefsTable.get('prefs');
  if (!prefs) return;

  const now = new Date().toISOString();
  const allSlots = ['breakfast', 'lunch', 'dinner'];

  const overrides = prefs.slot_restrictions?.component_slot_overrides ?? {};
  for (const [idStr, allowedSlots] of Object.entries(overrides)) {
    const componentId = Number(idStr);
    const excluded = allSlots.filter((slot) => !(allowedSlots as string[]).includes(slot));
    if (excluded.length === 0) continue;

    const comp = await componentsTable.get(componentId);
    const compName = comp?.name ?? String(componentId);

    await rulesTable.add({
      name: `${compName} slot restriction (migrated)`,
      enabled: true,
      compiled_filter: {
        type: 'scheduling-rule',
        effect: 'exclude',
        days: null,
        slots: excluded,
        match: { mode: 'component', component_id: componentId },
      },
      created_at: now,
    });
  }

  const baseTypeSlots = prefs.slot_restrictions?.base_type_slots ?? {};
  for (const [baseType, allowedSlots] of Object.entries(baseTypeSlots)) {
    await rulesTable.add({
      name: `${baseType} slot assignment (migrated)`,
      enabled: true,
      compiled_filter: {
        type: 'meal-template',
        base_type: baseType,
        days: null,
        slots: null,
        allowed_slots: allowedSlots,
        exclude_component_types: [],
        exclude_extra_categories: [],
        require_extra_category: null,
      },
      created_at: now,
    });
  }

  const baseTypeRules = prefs.base_type_rules ?? [];
  for (const rule of baseTypeRules) {
    if (!rule.required_extra_category) continue;
    await rulesTable.add({
      name: `${rule.base_type} required ${rule.required_extra_category} (migrated)`,
      enabled: true,
      compiled_filter: {
        type: 'meal-template',
        base_type: rule.base_type,
        days: null,
        slots: null,
        allowed_slots: null,
        exclude_component_types: [],
        exclude_extra_categories: [],
        require_extra_category: rule.required_extra_category,
      },
      created_at: now,
    });
  }

  await prefsTable.update('prefs', {
    'slot_restrictions.base_type_slots': {},
    'slot_restrictions.component_slot_overrides': {},
    base_type_rules: [],
  });
});

export function migrateMealTemplateSelector(cf: unknown): unknown {
  if (!cf || typeof cf !== 'object' || !('type' in cf)) return cf;
  const record = cf as Record<string, unknown>;

  if (record.type === 'meal-template' && 'base_type' in record && !('selector' in record)) {
    const { base_type, ...rest } = record;
    return {
      ...rest,
      selector: { mode: 'base', base_type },
    };
  }

  return cf;
}

db.version(8).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
}).upgrade((tx) => {
  return tx.table('rules').toCollection().modify((rule) => {
    rule.compiled_filter = migrateMealTemplateSelector(rule.compiled_filter);
  });
});

export function migrateToCompiledRule(cf: unknown): unknown {
  if (!cf || typeof cf !== 'object' || !('type' in cf)) return cf;
  const record = cf as Record<string, unknown>;

  if (record.type === 'rule') return cf;

  if (record.type === 'no-repeat') {
    return {
      type: 'rule',
      target: { mode: 'component_type', component_type: record.component_type },
      scope: { days: null, slots: null },
      effects: [{ kind: 'no_repeat' }],
    };
  }

  if (record.type === 'scheduling-rule') {
    const match = record.match as Record<string, unknown>;
    const target = match.mode === 'tag'
      ? { mode: 'tag', filter: match.filter }
      : { mode: 'component', component_id: match.component_id };
    const effectKind = record.effect === 'filter-pool'
      ? 'filter_pool'
      : record.effect === 'require-one'
        ? 'require_one'
        : 'exclude';

    return {
      type: 'rule',
      target,
      scope: { days: record.days ?? null, slots: record.slots ?? null },
      effects: [{ kind: effectKind }],
    };
  }

  if (record.type === 'meal-template') {
    const selector = record.selector as Record<string, unknown>;
    const target = selector.mode === 'base'
      ? { mode: 'base_type', base_type: selector.base_type }
      : selector.mode === 'tag'
        ? { mode: 'tag', filter: selector.filter }
        : { mode: 'component', component_id: selector.component_id };

    const effects: unknown[] = [];
    const allowedSlots = record.allowed_slots as string[] | null;
    if (allowedSlots !== null && Array.isArray(allowedSlots) && allowedSlots.length > 0) {
      effects.push({ kind: 'allowed_slots', slots: allowedSlots });
    }

    const excludeTypes = (record.exclude_component_types as string[] | undefined) ?? [];
    if (excludeTypes.length > 0) {
      effects.push({ kind: 'skip_component', component_types: excludeTypes });
    }

    if (record.require_extra_category !== null && record.require_extra_category !== undefined) {
      effects.push({ kind: 'require_extra', categories: [record.require_extra_category] });
    }

    return {
      type: 'rule',
      target,
      scope: { days: record.days ?? null, slots: record.slots ?? null },
      effects,
    };
  }

  return cf;
}

export function stripLegacyExcludeExtra(cf: unknown): unknown {
  if (!cf || typeof cf !== 'object' || !('type' in cf)) return cf;

  const record = cf as Record<string, unknown>;
  if (record.type !== 'rule' || !Array.isArray(record.effects)) return cf;

  return {
    ...record,
    effects: record.effects.filter((effect) => {
      if (!effect || typeof effect !== 'object' || !('kind' in effect)) return true;
      return (effect as { kind?: unknown }).kind !== 'exclude_extra';
    }),
  };
}

function buildCategoryLookup(categories: OldCategory[]): CategoryLookup {
  return {
    base: new Map(
      categories
        .filter((category) => category.kind === 'base')
        .map((category) => [category.name, category.id]),
    ),
    extra: new Map(
      categories
        .filter((category) => category.kind === 'extra')
        .map((category) => [category.name, category.id]),
    ),
  };
}

function migrateRuleCategoryRefs(compiledFilter: unknown, categoryLookup: CategoryLookup): unknown {
  if (!compiledFilter || typeof compiledFilter !== 'object') {
    return compiledFilter;
  }

  const rule = compiledFilter as Record<string, unknown>;
  if (rule.type !== 'rule') {
    return compiledFilter;
  }

  const nextRule: Record<string, unknown> = { ...rule };
  if (rule.target && typeof rule.target === 'object') {
    const target = rule.target as Record<string, unknown>;
    if (target.mode === 'base_type' && typeof target.base_type === 'string') {
      nextRule.target = {
        mode: 'base_category',
        category_id: categoryLookup.base.get(target.base_type) ?? null,
      };
    }
  }

  if (Array.isArray(rule.effects)) {
    nextRule.effects = rule.effects.map((effect) => {
      if (!effect || typeof effect !== 'object') {
        return effect;
      }

      const effectRecord = effect as Record<string, unknown>;
      if (effectRecord.kind !== 'require_extra' || !Array.isArray(effectRecord.categories)) {
        return effect;
      }

      return {
        ...effectRecord,
        category_ids: effectRecord.categories
          .map((name) => (typeof name === 'string' ? categoryLookup.extra.get(name) ?? null : null))
          .filter((id): id is number => id !== null),
      };
    });
  }

  return nextRule;
}

function backfillLegacyCurryCompatibility(
  component: LegacyComponent,
  categoryLookup: CategoryLookup,
): number[] | undefined {
  if (component.compatible_base_category_ids !== undefined) {
    return component.compatible_base_category_ids;
  }

  if (component.componentType === 'subzi') {
    return component.compatible_base_types
      ?.map((name) => categoryLookup.base.get(name) ?? null)
      .filter((id): id is number => id !== null);
  }

  if (component.componentType !== 'curry') {
    return undefined;
  }

  const seedCategoryLookup = {
    base: Object.fromEntries(categoryLookup.base.entries()),
    extra: Object.fromEntries(categoryLookup.extra.entries()),
  } as SeedCategoryLookup;

  return resolveSeededCurryCompatibilityIds(component.name, seedCategoryLookup)
    ?? [...categoryLookup.base.values()];
}

function normalizeComponentCategoryRefs(
  component: LegacyComponent,
  category: OldCategory & { id: number },
): LegacyComponent {
  const nextComponent: LegacyComponent = { ...component };

  if (nextComponent.componentType === 'extra') {
    delete nextComponent.compatible_base_category_ids;
    delete nextComponent.compatible_base_types;
  }

  if (category.kind === 'base') {
    if (nextComponent.base_category_id === category.id) {
      nextComponent.base_category_id = null;
      delete nextComponent.base_type;
    }

    if (
      nextComponent.componentType === 'curry'
      && Array.isArray(nextComponent.compatible_base_category_ids)
    ) {
      nextComponent.compatible_base_category_ids = nextComponent.compatible_base_category_ids.filter(
        (id) => id !== category.id,
      );
    } else if (Array.isArray(nextComponent.compatible_base_category_ids)) {
      nextComponent.compatible_base_category_ids = nextComponent.compatible_base_category_ids.filter(
        (id) => id !== category.id,
      );
    }

    if (Array.isArray(nextComponent.compatible_base_types)) {
      nextComponent.compatible_base_types = nextComponent.compatible_base_types.filter(
        (name) => name !== category.name,
      );
    }
  }

  if (category.kind === 'extra' && nextComponent.extra_category_id === category.id) {
    nextComponent.extra_category_id = null;
    delete nextComponent.extra_category;
  }

  return nextComponent;
}

function seedBuiltInCategories(now: string): OldCategory[] {
  return BUILT_IN_CATEGORY_SEEDS.map((seed, index) => ({
    id: index + 1,
    kind: seed.kind,
    name: seed.name,
    created_at: now,
  }));
}

export function migrateLegacyCategoryData(fixture: LegacyCategoryMigrationFixture) {
  const categories = seedBuiltInCategories(new Date().toISOString());
  const categoryLookup = buildCategoryLookup(categories);

  const components = fixture.components.map((component) => {
    const nextComponent: LegacyComponent = {
      ...component,
      base_category_id:
        component.base_category_id
        ?? (component.base_type ? categoryLookup.base.get(component.base_type) ?? null : undefined),
      extra_category_id:
        component.extra_category_id
        ?? (component.extra_category ? categoryLookup.extra.get(component.extra_category) ?? null : undefined),
    };

    if (component.componentType === 'extra') {
      delete nextComponent.compatible_base_category_ids;
      delete nextComponent.compatible_base_types;
      return nextComponent;
    }

    const compatibleBaseCategoryIds = backfillLegacyCurryCompatibility(component, categoryLookup);
    if (compatibleBaseCategoryIds !== undefined) {
      nextComponent.compatible_base_category_ids = compatibleBaseCategoryIds;
    }

    return nextComponent;
  });

  return {
    categories,
    components,
    normalizeDeletedCategory(deletedCategoryId: number) {
      const category = categories.find((candidate) => candidate.id === deletedCategoryId);
      if (!category?.id) {
        return { categories, components };
      }
      const deletedCategory = category as OldCategory & { id: number };

      return {
        categories: categories.filter((candidate) => candidate.id !== deletedCategoryId),
        components: components.map((component) => normalizeComponentCategoryRefs(component, deletedCategory)),
      };
    },
  };
}

export function buildCategoryMigrationFixture(): LegacyCategoryMigrationFixture {
  return {
    components: [
      {
        name: 'Lemon Rice',
        componentType: 'base',
        base_type: 'rice-based',
        dietary_tags: ['veg'],
        regional_tags: ['south-indian'],
        occasion_tags: [],
        created_at: '',
      },
      {
        name: 'Roti',
        componentType: 'base',
        base_type: 'bread-based',
        dietary_tags: ['veg'],
        regional_tags: ['north-indian'],
        occasion_tags: [],
        created_at: '',
      },
      {
        name: 'Rasam',
        componentType: 'extra',
        extra_category: 'liquid',
        compatible_base_types: ['rice-based'],
        dietary_tags: ['veg'],
        regional_tags: ['south-indian'],
        occasion_tags: [],
        created_at: '',
      },
      {
        name: 'Pickle',
        componentType: 'extra',
        extra_category: 'condiment',
        compatible_base_types: ['rice-based', 'bread-based'],
        dietary_tags: ['veg'],
        regional_tags: ['pan-indian'],
        occasion_tags: [],
        created_at: '',
      },
    ],
  };
}

db.version(9).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
}).upgrade((tx) => {
  return tx.table('rules').toCollection().modify((rule) => {
    rule.compiled_filter = migrateToCompiledRule(rule.compiled_filter);
  });
});

db.version(10).stores({
  components: '++id, componentType, base_type, extra_category, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
}).upgrade((tx) => {
  return tx.table('rules').toCollection().modify((rule) => {
    rule.compiled_filter = stripLegacyExcludeExtra(rule.compiled_filter);
  });
});

db.version(11).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *compatible_base_types, *compatible_base_category_ids, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
}).upgrade(async (tx) => {
  const categoriesTable = tx.table('categories');
  const componentsTable = tx.table('components');
  const rulesTable = tx.table('rules');
  const now = new Date().toISOString();

  const categoryIds = await Promise.all(
    BUILT_IN_CATEGORY_SEEDS.map((seed) =>
      categoriesTable.add({
        kind: seed.kind,
        name: seed.name,
        created_at: now,
      }),
    ),
  );

  const categories = BUILT_IN_CATEGORY_SEEDS.map((seed, index) => ({
    id: Number(categoryIds[index]),
    kind: seed.kind,
    name: seed.name,
    created_at: now,
  }));
  const categoryLookup = buildCategoryLookup(categories);

  await componentsTable.toCollection().modify((component) => {
    Object.assign(component, {
      base_category_id:
        component.base_category_id
        ?? (component.base_type ? categoryLookup.base.get(component.base_type) ?? null : component.base_category_id),
      extra_category_id:
        component.extra_category_id
        ?? (component.extra_category ? categoryLookup.extra.get(component.extra_category) ?? null : component.extra_category_id),
      compatible_base_category_ids:
        component.compatible_base_category_ids
        ?? component.compatible_base_types
          ?.map((name: string) => categoryLookup.base.get(name) ?? null)
          .filter((id: number | null): id is number => id !== null),
    });
  });

  await rulesTable.toCollection().modify((rule) => {
    rule.compiled_filter = migrateRuleCategoryRefs(rule.compiled_filter, categoryLookup);
  });
});

db.version(12).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *compatible_base_types, *compatible_base_category_ids, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
}).upgrade(async (tx) => {
  const categoryLookup = buildCategoryLookup(await tx.table('categories').toArray());

  await tx.table('components')
    .where('componentType')
    .equals('curry')
    .modify((component) => {
      component.compatible_base_category_ids = backfillLegacyCurryCompatibility(
        component as LegacyComponent,
        categoryLookup,
      );
    });
});

db.version(13).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *compatible_base_types, *compatible_base_category_ids, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
}).upgrade(async (tx) => {
  await tx.table('components')
    .where('componentType')
    .equals('extra')
    .modify((component) => {
      delete component.compatible_base_category_ids;
      delete component.compatible_base_types;
    });
});

// v14: rules move from compiled_filter to rule templates. Rules are converted by the meaning the old
// form stated; any that cannot be converted faithfully are dropped and listed in a notice.
export const RULE_MIGRATION_NOTICE_ID = 'rule-migration-v14';
/** The one notice that reports what deletes did to rules. */
export const RULE_CLEANUP_NOTICE_ID = 'rule-cleanup';
/** The rules v27 could not move to `tags`; written only when there are some. */
export const RULE_MIGRATION_NOTICE_V27_ID = 'rule-migration-v27';

db.version(14).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *compatible_base_types, *compatible_base_category_ids, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
}).upgrade(async (tx) => {
  const categories: OldCategory[] = await tx.table('categories').toArray();
  const components: OldDish[] = await tx.table('components').toArray();
  const oldRules: { id: number; name: string; enabled: boolean; compiled_filter: unknown; created_at: string }[] =
    await tx.table('rules').toArray();
  if (oldRules.length === 0) return;

  const ctx = {
    known: {
      components: new Set(components.map((c) => c.id)),
      baseCategories: new Set(categories.filter((c) => c.kind === 'base').map((c) => c.id)),
      extraCategories: new Set(categories.filter((c) => c.kind === 'extra').map((c) => c.id)),
    },
    // Rows this old upgrade reads all have a type.
    componentTypes: new Map(components.map((c) => [c.id, c.componentType as ConvertedPartKey])),
  };
  const converted: ConvertedRule[] = [];
  const dropped: DroppedRule[] = [];
  for (const row of oldRules) {
    const result = convertLegacyRule(row, ctx);
    if (result.ok) converted.push(...result.rules);
    else dropped.push(result.dropped);
  }

  await tx.table('rules').clear();
  await tx.table('rules').bulkAdd(converted);
  const notice: NoticeRecord = {
    id: RULE_MIGRATION_NOTICE_ID,
    kind: 'rule-migration',
    converted: converted.length,
    dropped,
    created_at: new Date().toISOString(),
    dismissed: dropped.length === 0,
  };
  await tx.table('notices').put(notice);
});

// v15: compatibility lists on components become rules the component owns. A curry's or subzi's
// compatible base categories become `pairs_with`; an extra's incompatible curry types become
// `avoid_with`. An empty subzi list was never enforced, so it stays unrestricted rather than
// becoming "never planned" as an empty curry list is.
db.version(15).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
}).upgrade(async (tx) => {
  const baseCategories = new Set(
    (await tx.table('categories').toArray() as OldCategory[]).filter((c) => c.kind === 'base').map((c) => c.id),
  );
  const now = new Date().toISOString();
  const pairings: Omit<LegacyRuleRecord, 'id'>[] = [];
  const isCurryCategory = (c: string): c is CurryCategory => (CURRY_CATEGORIES as readonly string[]).includes(c);
  await tx.table('components').toCollection().modify((component: LegacyComponent & { id: number }) => {
    const ids = component.compatible_base_category_ids?.filter((id) => baseCategories.has(id));
    if (ids && (component.componentType === 'curry' || (component.componentType === 'subzi' && ids.length > 0))) {
      pairings.push({ ...pairingRule(component, ids), enabled: true, created_at: now });
    }
    const clashes = component.incompatible_curry_categories?.filter(isCurryCategory) ?? [];
    if (component.componentType === 'extra' && clashes.length > 0) {
      pairings.push({ ...curryClashRule(component, clashes), enabled: true, created_at: now });
    }
    delete component.compatible_base_category_ids;
    delete component.compatible_base_types;
    delete component.incompatible_curry_categories;
  });
  await tx.table('rules').bulkAdd(pairings);
});

// v16: what the planner used to apply by itself becomes stored rules. The per-meal extras limits
// (preferences) and the default preferences (a curry and subzi in each meal, variety, frequency)
// become ordinary rules; calendar occasion tags (`everyday`, `weekday`, `weekend`, `monday` …)
// become an `allowed_days` rule the dish owns; an empty base pairing ("never planned") becomes an
// explicit `exclude` rule the dish owns. An earlier v15 may have run already, so this also converts
// whatever it left on components, and never gives a dish a second owned rule of the same type.
db.version(16).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
}).upgrade(async (tx) => {
  const now = new Date().toISOString();
  const rulesTable = tx.table('rules');
  const added: Omit<LegacyRuleRecord, 'id'>[] = [];
  const add = (r: Omit<LegacyRuleRecord, 'id' | 'enabled' | 'created_at'>) => added.push({ ...r, enabled: true, created_at: now });

  // A library that was never seeded gets the defaults with its first dishes instead.
  if ((await tx.table('components').count()) > 0) {
    const prefs = await tx.table('preferences').get('prefs');
    defaultRules({ ...DEFAULT_EXTRA_LIMITS, ...prefs?.extra_quantity_limits }).forEach(add);
  }
  await tx.table('preferences').clear();

  const rules: LegacyRuleRecord[] = await rulesTable.toArray();
  const names = new Map((await tx.table('components').toArray() as OldDish[]).map((c) => [c.id, c.name]));
  const owns = (id: number, template: string) => rules.some((r) => r.owner_component_id === id && r.spec.template === template);

  for (const rule of rules) {
    if (rule.owner_component_id !== undefined && pairingCategories(rule)?.length === 0) {
      await rulesTable.delete(rule.id);
      if (!owns(rule.owner_component_id, 'exclude')) {
        add(exclusionRule({ id: rule.owner_component_id, name: names.get(rule.owner_component_id) ?? rule.name }));
      }
    }
  }

  const isCurryCategory = (c: string): c is CurryCategory => (CURRY_CATEGORIES as readonly string[]).includes(c);
  await tx.table('components').toCollection().modify((component: LegacyComponent & { id: number }) => {
    const tags = component.occasion_tags ?? [];
    const days = legacyOccasionDays(tags);
    if (days && !owns(component.id, 'allowed_days')) add(dayRule(component, days));
    component.occasion_tags = tags.filter((t) => !LEGACY_CALENDAR_TAGS.includes(t));

    const clashes = component.incompatible_curry_categories?.filter(isCurryCategory) ?? [];
    if (component.componentType === 'extra' && clashes.length > 0 && !owns(component.id, 'avoid_with')) {
      add(curryClashRule(component, clashes));
    }
    const bases = component.compatible_base_category_ids;
    if (component.componentType === 'curry' && Array.isArray(bases) && !owns(component.id, 'pairs_with') && !owns(component.id, 'exclude')) {
      add(bases.length ? pairingRule(component, bases) : exclusionRule(component));
    }
    delete component.compatible_base_category_ids;
    delete component.compatible_base_types;
    delete component.incompatible_curry_categories;
  });

  await rulesTable.bulkAdd(added);
});

// v17: the default rules get a stable key, so they stay recognisable after a rename and can be
// restored. Rules stored by v16 are matched by name; a default the user renamed cannot be told
// apart from their own rule and is left alone.
db.version(17).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
}).upgrade((tx) =>
  tx.table('rules').toCollection().modify((rule: LegacyRuleRecord) => {
    if (rule.default_key !== undefined || rule.owner_component_id !== undefined) return;
    const key = defaultKeyForName(rule.name);
    if (key) rule.default_key = key;
  }),
);

// v18: a meal is its base alone unless a rule asks for more. "A curry in every meal" and "A subzi in
// every meal" are switched off (kept, so they can be switched back on), and "Extras only when a rule asks
// for them" becomes the same preference for curries and subzis too.
db.version(18).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
}).upgrade((tx) => {
  const sides = defaultRules().find((r) => r.default_key === 'sides-only-when-asked')!;
  return tx.table('rules').toCollection().modify((rule: LegacyRuleRecord) => {
    if (rule.owner_component_id !== undefined) return;
    if (rule.default_key === 'want-curry' || rule.default_key === 'want-subzi') rule.enabled = false;
    if (rule.default_key === 'extras-only-when-asked') {
      rule.default_key = sides.default_key;
      rule.name = sides.name;
      rule.spec = sides.spec;
    }
  });
});

// v19: a one-off cleanup. Duplicate hand-written rules (a seed that ran twice) go. The curry and subzi
// defaults v18 switched off go too, unless the user changed them, in which case they stay as ordinary rules.
// A hand-written "also include" rule that is just "serve these dishes with these bases" becomes a served-with
// link each dish owns, so it is edited from the dish's form.
const RETIRED_WANTS: Record<string, { name: string; spec: unknown }> = {
  'want-curry': { name: 'A curry in every meal', spec: { template: 'require', params: { match: is('componentType', 'curry'), strength: 'prefer', cost: 5 } } },
  'want-subzi': { name: 'A subzi in every meal', spec: { template: 'require', params: { match: is('componentType', 'subzi'), strength: 'prefer', cost: 5 } } },
};

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

db.version(19).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
}).upgrade(async (tx) => {
  const rulesTable = tx.table('rules');
  const rules = (await rulesTable.toArray() as LegacyRuleRecord[]).sort((a, b) => a.id - b.id);
  const components = new Map((await tx.table('components').toArray() as OldDish[]).map((c) => [c.id, c]));
  const baseCategories = new Set(
    (await tx.table('categories').toArray() as OldCategory[]).filter((c) => c.kind === 'base').map((c) => c.id),
  );
  const removed = new Set<number>();
  const changed = new Map<number, LegacyRuleRecord>();
  const added: Omit<LegacyRuleRecord, 'id'>[] = [];
  const now = new Date().toISOString();
  const unowned = () => rules.filter((r) => r.owner_component_id === undefined && !removed.has(r.id));

  const seen = new Set<string>();
  for (const rule of unowned()) {
    const key = JSON.stringify([rule.name, rule.spec, rule.enabled]);
    if (seen.has(key)) removed.add(rule.id);
    else seen.add(key);
  }

  for (const rule of unowned()) {
    const retired = rule.default_key === undefined ? undefined : RETIRED_WANTS[rule.default_key];
    if (!retired) continue;
    if (!rule.enabled && rule.name === retired.name && sameValue(rule.spec, retired.spec)) {
      removed.add(rule.id);
    } else {
      delete rule.default_key;
      changed.set(rule.id, rule);
    }
  }

  // Served-with links by owner and slot; a dish owns at most one per slot, so new values merge into it.
  const links = new Map<string, LegacyRuleRecord | Omit<LegacyRuleRecord, 'id'>>();
  for (const rule of rules) {
    const slot = rule.owner_component_id === undefined ? undefined : ownedSlot(rule);
    if (slot?.startsWith('serve:')) links.set(`${rule.owner_component_id}:${slot}`, rule);
  }
  const isSide = (id: number) => ['curry', 'subzi', 'extra'].includes(components.get(id)?.componentType ?? '');
  for (const rule of unowned()) {
    if (rule.spec.template !== 'require_with') continue;
    const p = rule.spec.params;
    const dishes = [...new Set<number>(p.components ?? [])];
    if ((p.extraCategories ?? []).length > 0 || dishes.length === 0 || !dishes.every(isSide)) continue;
    const when = p.when as Matcher;
    if (!isLeaf(when) || (when.op !== 'eq' && when.op !== 'in')) continue;
    const values = [when.value].flat() as number[];
    const target = when.field === 'id' && values.every((id) => components.get(id)?.componentType === 'base') ? 'base_dish'
      : when.field === 'base_category_id' && values.every((id) => baseCategories.has(id)) ? 'base_category'
        : undefined;
    if (!target || values.length === 0) continue;

    const left: number[] = [];
    for (const id of dishes) {
      const dish = { id, name: components.get(id)!.name };
      const key = `${id}:serve:${target}`;
      const own = { ...linkRule(dish, { mode: 'serve', target, values, strength: strengthOf(p), scope: p.scope }), enabled: rule.enabled, created_at: now };
      const existing = links.get(key);
      if (!existing) {
        links.set(key, own);
        added.push(own);
        continue;
      }
      // Merge only into a link that holds just as firmly, at the same times and is just as switched on, so no
      // pairing changes meaning; otherwise the dish stays in the hand-written rule.
      const link = readLink(existing)!;
      if (existing.enabled !== rule.enabled || link.strength !== strengthOf(p) || !sameValue(link.scope, readLink(own)!.scope)) {
        left.push(id);
        continue;
      }
      existing.spec = linkRule(dish, { ...link, values: [...new Set([...link.values, ...values])] }).spec;
      if ('id' in existing) changed.set(existing.id, existing);
    }
    if (left.length === 0) {
      removed.add(rule.id);
    } else if (left.length < dishes.length) {
      rule.spec = { ...rule.spec, params: { ...p, components: left } };
      changed.set(rule.id, rule);
    }
  }

  await rulesTable.bulkDelete([...removed]);
  await rulesTable.bulkPut([...changed.values()].filter((r) => !removed.has(r.id)));
  await rulesTable.bulkAdd(added);
});

// v20: a library seeded twice holds two of every category and dish. Each duplicate (same kind and name for a
// category, same type and name for a dish) is merged into the copy with the lowest id: dishes, rules and plans
// that pointed at a removed copy point at the kept one. A removed dish's own rules are dropped where the kept
// dish already has one for the same slot, and moved to it otherwise.
db.version(20).stores({
  categories: '++id, kind, name',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
}).upgrade(async (tx) => {
  const norm = (s: string) => s.trim().toLowerCase();
  const categories = await tx.table('categories').toArray() as OldCategory[];
  const categoryMap = duplicateIds(categories, (c) => `${c.kind}|${norm(c.name)}`);
  const kindOf = new Map(categories.map((c) => [c.id, c.kind]));
  const byKind = (kind: CategoryKind) => new Map([...categoryMap].filter(([id]) => kindOf.get(id) === kind));
  const maps: IdMaps = { component: new Map(), baseCategory: byKind('base'), extraCategory: byKind('extra') };

  const components = (await tx.table('components').toArray() as OldDish[]).map((c) => ({
    ...c,
    ...(c.base_category_id != null ? { base_category_id: maps.baseCategory.get(c.base_category_id) ?? c.base_category_id } : {}),
    ...(c.extra_category_id != null ? { extra_category_id: maps.extraCategory.get(c.extra_category_id) ?? c.extra_category_id } : {}),
  }));
  maps.component = duplicateIds(components, (c) => `${c.componentType}|${norm(c.name)}`);
  if (categoryMap.size === 0 && maps.component.size === 0) return;

  await tx.table('components').bulkPut(components.filter((c) => !maps.component.has(c.id)));
  await tx.table('components').bulkDelete([...maps.component.keys()]);
  await tx.table('categories').bulkDelete([...categoryMap.keys()]);

  const rules = (await tx.table('rules').toArray() as LegacyRuleRecord[]).sort((a, b) => a.id - b.id);
  const removed = new Set<number>();
  const slotsOf = new Map<number, Set<string>>();
  for (const rule of rules) {
    rule.spec = remapSpec(rule.spec, maps);
    const owner = rule.owner_component_id;
    if (owner === undefined) continue;
    const keeper = maps.component.get(owner) ?? owner;
    const slot = ownedSlot(rule) ?? rule.spec.template;
    const taken = slotsOf.get(keeper) ?? new Set<string>();
    // Rules come in id order, so the kept dish's own rule (older) claims its slot first.
    if (taken.has(slot)) { removed.add(rule.id); continue; }
    taken.add(slot);
    slotsOf.set(keeper, taken);
    rule.owner_component_id = keeper;
  }
  const seen = new Set<string>();
  for (const rule of rules) {
    if (removed.has(rule.id) || rule.owner_component_id !== undefined) continue;
    const key = JSON.stringify([rule.name, rule.spec, rule.enabled]);
    if (seen.has(key)) removed.add(rule.id);
    else seen.add(key);
  }
  await tx.table('rules').bulkPut(rules.filter((r) => !removed.has(r.id)));
  await tx.table('rules').bulkDelete([...removed]);

  if (maps.component.size === 0) return;
  const plan = await tx.table('active_plan').get('current') as LegacyActivePlanRecord | undefined;
  if (plan) await tx.table('active_plan').put({ ...plan, plan: { slots: remapSlots(plan.plan.slots, maps.component) } });
  const saved = await tx.table('saved_plans').toArray() as LegacySavedPlanRecord[];
  await tx.table('saved_plans').bulkPut(saved.map((p) => ({ ...p, slots: { slots: remapSlots(p.slots.slots, maps.component) } })));
  const one = (id: number | undefined) => (id === undefined ? id : maps.component.get(id) ?? id);
  const meals = await tx.table('meals').toArray() as LegacyMealRecord[];
  await tx.table('meals').bulkPut(meals.map((m) => ({ ...m, base_id: one(m.base_id)!, curry_id: one(m.curry_id), subzi_id: one(m.subzi_id) })));
  const extras = await tx.table('meal_extras').toArray() as LegacyMealExtra[];
  const moved = extras.filter((e) => maps.component.has(e.component_id));
  await tx.table('meal_extras').bulkDelete(moved.map((e) => [e.meal_id, e.component_id]));
  await tx.table('meal_extras').bulkPut(moved.map((e) => ({ ...e, component_id: maps.component.get(e.component_id)! })));
});

// v21: meal parts, part categories and tag groups become data, stored beside today's fields (which stay the
// source of truth). This upgrade converts existing databases: parts Base, Curry, Subzi and Extras and the four
// tag groups are created even when the library is empty. Dexie does not run an upgrade on a brand-new database,
// so a new database gets its parts and tag groups from the seed instead. Every category gets its part, each
// curry type in use becomes a Curry category, and every dish gets `part_id`, `category_id` and `tags` derived
// from its old fields.
db.version(21).stores({
  categories: '++id, kind, name, part_id',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, part_id, category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
}).upgrade(async (tx) => {
  const created_at = new Date().toISOString();
  const partTypes = Object.keys(CONVERTED_PARTS) as (keyof typeof CONVERTED_PARTS)[];
  const partIds = await tx.table('parts').bulkAdd(
    partTypes.map((t) => ({ ...CONVERTED_PARTS[t], created_at })),
    { allKeys: true },
  ) as number[];
  const parts = Object.fromEntries(partTypes.map((t, i) => [t, partIds[i]])) as ConvertLookup['parts'];
  const groupIds = await tx.table('tag_groups').bulkAdd(
    CONVERTED_TAG_GROUP_KEYS.map((k) => {
      const { name, position, multiple, values } = CONVERTED_TAG_GROUPS[k];
      return { name, position, multiple, values: values.map((v, i) => ({ id: i + 1, name: v })), created_at };
    }),
    { allKeys: true },
  ) as number[];
  const tagGroups = Object.fromEntries(CONVERTED_TAG_GROUP_KEYS.map((k, i) => [k, groupIds[i]])) as Record<(typeof CONVERTED_TAG_GROUP_KEYS)[number], number>;

  const converted = convertLibrary(
    {
      categories: await tx.table('categories').toArray() as OldCategory[],
      components: await tx.table('components').toArray() as OldDish[],
    },
    { parts, tagGroups },
  );
  await tx.table('categories').bulkPut(converted.categories);
  const newCategories = converted.newCategories.map((c) => ({ ...c, created_at }));
  const newIds = await tx.table('categories').bulkAdd(newCategories, { allKeys: true }) as number[];

  // Second pass: curries can only point at their Curry category now that it has an id.
  const lookup: ConvertLookup = {
    parts,
    curryCategory: new Map(newCategories.map((c, i) => [c.name as CurryCategory, newIds[i]])),
    knownCategories: new Set([...converted.categories.map((c) => c.id), ...newIds]),
    tagGroups: Object.fromEntries(
      CONVERTED_TAG_GROUP_KEYS.map((k) => [k, { id: tagGroups[k], valueId: convertedValueIds(k) }]),
    ) as ConvertLookup['tagGroups'],
  };
  await tx.table('components').bulkPut(converted.components.map((c) => convertDish(c, lookup)));
});

// v22: "one curry and one subzi per meal" was built into the planner; it becomes two stored Always rules the
// user can see and edit, added after the stored rules. A library that was never seeded gets them from the seed
// instead (as v16 leaves the defaults to it).
db.version(22).stores({
  categories: '++id, kind, name, part_id',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, part_id, category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
}).upgrade(async (tx) => {
  if ((await tx.table('components').count()) === 0) return;
  const created_at = new Date().toISOString();
  await tx.table('rules').bulkAdd(capRules().map((r) => ({ ...r, enabled: true, created_at })));
});

// v23: the four converted parts and tag groups are found by `legacy`, so they can be renamed. Only the rows that
// still carry a converted name get it; a library with no parts yet (never seeded) gets nothing.
db.version(23).stores({
  categories: '++id, kind, name, part_id',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, part_id, category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
}).upgrade(async (tx) => {
  const partTypes = Object.keys(CONVERTED_PARTS) as (keyof typeof CONVERTED_PARTS)[];
  const parts = await tx.table('parts').toArray() as PartRecord[];
  for (const t of partTypes) {
    const part = parts.find((p) => p.name === CONVERTED_PARTS[t].name);
    if (part) await tx.table('parts').update(part.id, { legacy: t });
  }
  const groups = await tx.table('tag_groups').toArray() as TagGroupRecord[];
  for (const k of CONVERTED_TAG_GROUP_KEYS) {
    const group = groups.find((g) => g.name === CONVERTED_TAG_GROUPS[k].name);
    if (group) await tx.table('tag_groups').update(group.id, { legacy: k });
  }
});

// v24: stored rules and links name parts and categories by id (see `convertRuleSpec`). Links run top to bottom: a dish
// that "comes with" a dish of a higher part is now added when that dish is in the meal. A curry type a rule names gets
// its Curry category first, as v21 made them, when no dish used it then. Only the spec changes, and only where it
// converts; a spec that cannot be converted stays as it was, for `compileRules` to name. A library without the
// converted parts (never seeded) is left alone.
db.version(24).stores({
  categories: '++id, kind, name, part_id',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, part_id, category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
}).upgrade(async (tx) => {
  const rules = await tx.table('rules').toArray() as RuleRecord[];
  const parts = (await tx.table('parts').toArray() as PartRecord[]).sort((a, b) => a.position - b.position);
  const legacyId = (t: keyof typeof CONVERTED_PARTS) => parts.find((p) => p.legacy === t)?.id;
  const [base, curry, subzi, extra] = (['base', 'curry', 'subzi', 'extra'] as const).map(legacyId);
  if (rules.length === 0 || base === undefined || curry === undefined || subzi === undefined || extra === undefined) return;
  const legacy = { base, curry, subzi, extra };

  const components = await tx.table('components').toArray() as OldDish[];
  const categories = await tx.table('categories').toArray() as OldCategory[];
  const curryCategories = new Map(categories.filter((c) => c.part_id === curry).map((c) => [c.id, c]));
  // A curry type's category: the one its curries were given (it may since have been renamed), else the one of its name.
  const curryCategory = new Map<CurryCategory, number>();
  for (const c of components) {
    if (c.componentType === 'curry' && c.curry_category && c.category_id != null && curryCategories.has(c.category_id) && !curryCategory.has(c.curry_category)) {
      curryCategory.set(c.curry_category, c.category_id);
    }
  }
  for (const c of curryCategories.values()) {
    if (c.kind === 'curry' && (CURRY_CATEGORIES as readonly string[]).includes(c.name) && !curryCategory.has(c.name as CurryCategory)) curryCategory.set(c.name as CurryCategory, c.id);
  }
  const named = new Set(rules.flatMap((r) => curryTypesNamed(r.spec)));
  const missing = CURRY_CATEGORIES.filter((t) => named.has(t) && !curryCategory.has(t));
  if (missing.length) {
    const created_at = new Date().toISOString();
    const ids = await tx.table('categories').bulkAdd(missing.map((name) => ({ kind: 'curry', name, part_id: curry, created_at })), { allKeys: true }) as number[];
    missing.forEach((t, i) => curryCategory.set(t, ids[i]));
  }

  const ctx = {
    legacy,
    parts: parts.map(({ id, name, varied, legacy: l }) => ({ id, name, varied, ...(l && { legacy: l }) })),
    curryCategory,
    partOf: new Map(components.map((c) => [c.id, c.part_id ?? legacy[c.componentType as ConvertedPartKey]])),
  };
  const changed = rules.flatMap((rule) => {
    const out = convertRuleSpec(rule.spec, ctx, rule.default_key);
    return 'spec' in out && !sameValue(out.spec, rule.spec) ? [{ ...rule, spec: out.spec }] : [];
  });
  await tx.table('rules').bulkPut(changed);
});

// v25: plans are stored by part (dish ids keyed by part id) and locks by dish (`monday-lunch: [ids]`); a role lock
// whose role held no dish holds nothing and is dropped. A dish saved with no part gets its part, category and tags
// as v21 gave them. A library without the converted parts (never seeded) is left alone.
db.version(25).stores({
  categories: '++id, kind, name, part_id',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, part_id, category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id, base_id, curry_id, subzi_id',
  meal_extras: '[meal_id+component_id], meal_id, component_id',
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
}).upgrade(async (tx) => {
  const parts = await tx.table('parts').toArray() as PartRecord[];
  const legacyId = (t: keyof typeof CONVERTED_PARTS) => parts.find((p) => p.legacy === t)?.id;
  const [base, curry, subzi, extra] = (['base', 'curry', 'subzi', 'extra'] as const).map(legacyId);
  if (base === undefined || curry === undefined || subzi === undefined || extra === undefined) return;
  const legacy = { base, curry, subzi, extra };

  // Dishes first: only those with no part, and only the fields they lack.
  const groups = await tx.table('tag_groups').toArray() as TagGroupRecord[];
  const groupOf = (k: (typeof CONVERTED_TAG_GROUP_KEYS)[number]) => groups.find((g) => g.legacy === k);
  const partless = (await tx.table('components').toArray() as OldDish[]).filter((c) => c.part_id == null && c.componentType !== undefined && c.componentType in legacy);
  if (partless.length && CONVERTED_TAG_GROUP_KEYS.every((k) => groupOf(k))) {
    const categories = await tx.table('categories').toArray() as OldCategory[];
    const lookup: ConvertLookup = {
      parts: legacy,
      curryCategory: new Map(categories.filter((c) => c.kind === 'curry').map((c) => [c.name as CurryCategory, c.id])),
      knownCategories: new Set(categories.map((c) => c.id)),
      tagGroups: Object.fromEntries(
        CONVERTED_TAG_GROUP_KEYS.map((k) => [k, { id: groupOf(k)!.id, valueId: tagValueIds(k, groupOf(k)!.values) }]),
      ) as ConvertLookup['tagGroups'],
    };
    await tx.table('components').bulkPut(partless.map((c) => {
      const converted = convertDish(c, lookup);
      return {
        ...c,
        part_id: converted.part_id,
        ...(c.category_id == null && converted.category_id !== undefined ? { category_id: converted.category_id } : {}),
        tags: c.tags ?? converted.tags,
      };
    }));
  }

  const byPart = (plan: LegacyWeeklyPlan): WeeklyPlan => ({ slots: plan.slots.map((s) => upgradeSlot(s, legacy)) });
  const active = await tx.table('active_plan').get('current') as LegacyActivePlanRecord | undefined;
  if (active) {
    await tx.table('active_plan').put({ ...active, plan: byPart(active.plan), locks: upgradeLocks(active.locks ?? {}, active.plan.slots) });
  }
  const saved = await tx.table('saved_plans').toArray() as LegacySavedPlanRecord[];
  await tx.table('saved_plans').bulkPut(saved.map((p) => ({ ...p, slots: byPart(p.slots), locks: upgradeLocks(p.locks ?? {}, p.slots.slots) })));
});

// v26: a saved meal is stored by part, like a plan slot (`parts: { partId: [dishIds] }`), with its `meal_extras` rows
// folded in. Each dish goes under its own `part_id` (the base, curry and subzi first, then the extras), so the fold never
// depends on the library having the converted parts (a dish saved with no part takes the part for its type, if there is one); a part a meal holds no dish for has no key, and a dish that no
// longer exists is dropped. `meal_extras: null` still lets the upgrade read the table: Dexie runs it against the previous
// version's tables, then drops the store (rule-migration.test.ts fails on a missing table).
db.version(26).stores({
  categories: '++id, kind, name, part_id',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, part_id, category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id',
  meal_extras: null,
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
}).upgrade(upgradeSavedMealsV26);

/** The v26 upgrade, named so a test can open a v25 database at v26 only (v29 drops the table it writes). */
export async function upgradeSavedMealsV26(tx: Transaction): Promise<void> {
  // A dish saved without a part takes the part whose `legacy` marker is its type (as `withPart` does); none, none.
  const parts = await tx.table('parts').toArray() as PartRecord[];
  const partOf = new Map((await tx.table('components').toArray() as OldDish[]).map((c) => [
    c.id, c.part_id ?? (c.componentType === undefined ? undefined : parts.find((p) => p.legacy === c.componentType)?.id),
  ]));
  const extras = await tx.table('meal_extras').toArray() as LegacyMealExtra[];
  const meals = await tx.table('meals').toArray() as LegacyMealRecord[];
  await tx.table('meals').bulkPut(meals.map(({ base_id, curry_id, subzi_id, ...rest }) => {
    const ids = [base_id, curry_id, subzi_id, ...extras.filter((e) => e.meal_id === rest.id).map((e) => e.component_id)];
    const byPart: Record<number, number[]> = {};
    for (const id of ids) {
      const part = id === undefined ? undefined : partOf.get(id);
      if (part != null) (byPart[part] ??= []).push(id!);
    }
    return { ...rest, parts: byPart };
  }));
}

/**
 * Upgrades v27 and v28: each name a stored rule's old tag leaf or a dish's old tag list holds that is not in the old
 * starting list of its group (v21 dropped such names from the dish's tags, and v27 skipped such rules) becomes a value
 * of that converted group, so the rewrite and the strip that follow keep it. Names are taken in the order first seen,
 * rules (by id) before dishes (by id), each once per group; a name the group already answers to (by position, or a
 * stored value of that name) is reused. A rule that would not convert anyway (corrupt) adds nothing, nor does a group
 * the library lost (it is never made again). Only groups that gain a value are written. Returns the groups as stored.
 *
 * It runs at the start of v27 (before the rules are rewritten; the dishes still hold their old lists then) and again
 * at the start of v28 (before the dishes are stripped), so a database opened at v27 has its dishes' names too. In one
 * open from v25 or v26 the second run finds every name already added and writes nothing.
 */
async function addOffListTagValues(tx: Transaction, opts: { rules: boolean }): Promise<TagGroupRecord[]> {
  const groups = await tx.table('tag_groups').toArray() as TagGroupRecord[];
  const ids: TagGroupIds = {};
  for (const g of groups) if (g.legacy) ids[g.legacy] = g.id;
  if (Object.keys(ids).length === 0) return groups;
  const rules = opts.rules ? await tx.table('rules').toArray() as RuleRecord[] : [];
  const dishes = await tx.table('components').toArray() as OldDish[]; // by id, the primary key
  const added = withTagValues(groups, [...rules.flatMap((r) => offListRuleNames(r.spec, ids)), ...dishes.flatMap(offListDishNames)]);
  if (added.length === 0) return groups;
  await tx.table('tag_groups').bulkPut(added);
  return groups.map((g) => added.find((a) => a.id === g.id) ?? g);
}

// v27: a stored rule that matches on dietary_tags, protein_tag, regional_tags or occasion_tags matches the same dishes
// through `tags`, so the dish fields can go (see `convertTagFields`). Only a rule naming one of them is written; every
// other row is untouched. A value outside the old list is first added to its group (`addOffListTagValues`), so it maps
// too. Only a corrupt rule (a value that is not a name, an operator the field did not take, several values where one
// goes) or one whose tag group the library lost is left exactly as it was (the old fields still read) and listed in a
// `rule-migration-v27` notice instead of being dropped.
db.version(27).stores({
  categories: '++id, kind, name, part_id',
  components: '++id, componentType, base_type, base_category_id, extra_category, extra_category_id, part_id, category_id, *dietary_tags, *regional_tags, *occasion_tags',
  meals: '++id',
  meal_extras: null,
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
}).upgrade(async (tx) => {
  const groups: TagGroupIds = {};
  const values: TagValueIds = {};
  for (const g of await addOffListTagValues(tx, { rules: true })) {
    if (!g.legacy) continue;
    groups[g.legacy] = g.id;
    // Value k of a starting group is the old list's k-th name: this assumes its starting values were never renamed or reordered.
    values[g.legacy] = tagValueIds(g.legacy, g.values);
  }
  const changed: RuleRecord[] = [];
  const unmapped: DroppedRule[] = [];
  for (const rule of await tx.table('rules').toArray() as RuleRecord[]) {
    const out = convertTagFields(rule.spec, groups, values);
    if ('spec' in out) changed.push({ ...rule, spec: out.spec as RuleRecord['spec'] });
    else if ('skipped' in out) unmapped.push({ id: rule.id, name: rule.name, reason: `${out.skipped}; the rule was left as it was` });
  }
  await tx.table('rules').bulkPut(changed);
  if (unmapped.length) {
    const notice: NoticeRecord = { id: RULE_MIGRATION_NOTICE_V27_ID, kind: 'rule-migration', converted: changed.length, dropped: unmapped, created_at: new Date().toISOString(), dismissed: false };
    await tx.table('notices').put(notice);
  }
});

// v28: a dish keeps only its part, category and tags; the old fields (component type, base and extra categories, curry
// type, the four tag lists) are dropped, and with them their indexes. A dish still missing its part or tags is
// converted first, as v25 did; its part, category and tags are only ever filled in, never overwritten, except that a
// dish's tags gain the names of its old lists that were outside the old starting list (each first added to its group by
// `addOffListTagValues`; v21 had dropped them). A dish that
// cannot be given a part (no converted parts, or a type that is not one of them) is left exactly as it was. Rules that
// still name an old field (ones v24 or v27 could not rewrite) are left too: `compileRules` names and skips them.
db.version(28).stores({
  categories: '++id, kind, name, part_id',
  components: '++id, part_id, category_id',
  meals: '++id',
  meal_extras: null,
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
}).upgrade(async (tx) => {
  const old = (await tx.table('components').toArray() as OldDish[]).filter((c) => OLD_DISH_KEYS.some((k) => k in c));
  if (old.length === 0) return;

  const groups = await addOffListTagValues(tx, { rules: false });
  // Value k of a starting group is the old list's k-th name: this assumes its starting values were never renamed or reordered.
  const tagGroups: TagValueGroups = {};
  for (const g of groups) if (g.legacy) tagGroups[g.legacy] = { id: g.id, valueId: tagValueIds(g.legacy, g.values), multiple: g.multiple };

  // The converter's lookup, as v25 built it; undefined when the library lacks a converted part or tag group.
  const parts = await tx.table('parts').toArray() as PartRecord[];
  const partOf = (t: ConvertedPartKey) => parts.find((p) => p.legacy === t)?.id;
  const groupOf = (k: (typeof CONVERTED_TAG_GROUP_KEYS)[number]) => groups.find((g) => g.legacy === k);
  const [base, curry, subzi, extra] = (['base', 'curry', 'subzi', 'extra'] as const).map(partOf);
  let lookup: ConvertLookup | undefined;
  if (base !== undefined && curry !== undefined && subzi !== undefined && extra !== undefined && CONVERTED_TAG_GROUP_KEYS.every((k) => groupOf(k))) {
    const categories = await tx.table('categories').toArray() as OldCategory[];
    lookup = {
      parts: { base, curry, subzi, extra },
      curryCategory: new Map(categories.filter((c) => c.kind === 'curry').map((c) => [c.name as CurryCategory, c.id])),
      knownCategories: new Set(categories.map((c) => c.id)),
      tagGroups: Object.fromEntries(
        CONVERTED_TAG_GROUP_KEYS.map((k) => [k, { id: groupOf(k)!.id, valueId: tagGroups[k]!.valueId }]),
      ) as ConvertLookup['tagGroups'],
    };
  }

  await tx.table('components').bulkPut(withoutOldFields(old, lookup, tagGroups));
});

// v29: saved meals are deleted (user decision, 2026-11-29): the feature had no UI, so the `meals` table and any rows in
// it are dropped. Categories belong to a part through `part_id`, so the `kind` a starting part's category carried is
// stripped, and its index dropped (`withoutCategoryKind`); a category without a part keeps its kind and is left as it
// was. Only those category rows are written; every other table is left as it was.
db.version(29).stores({
  categories: '++id, name, part_id',
  components: '++id, part_id, category_id',
  meals: null,
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
}).upgrade(async (tx) => {
  await tx.table('categories').bulkPut(withoutCategoryKind(await tx.table('categories').toArray() as OldCategory[]));
});

// v30 adds `app_state`, one row that says the library has been given its starting data ("new library" is decided by it,
// never by emptiness). A library that already has any part, dish, tag group, rule, category or saved plan was used, so it is marked started; one with none
// was never used and stays unset (still new). Only the `app_state` row is written.
db.version(30).stores({
  categories: '++id, name, part_id',
  components: '++id, part_id, category_id',
  meals: null,
  rules: '++id, owner_component_id',
  saved_plans: '++id, week_start',
  preferences: 'id',
  active_plan: 'id',
  notices: 'id',
  parts: '++id',
  tag_groups: '++id',
  app_state: 'id',
}).upgrade(async (tx) => {
  for (const name of ['parts', 'components', 'tag_groups', 'rules', 'categories', 'saved_plans']) {
    if ((await tx.table(name).count()) > 0) {
      await tx.table('app_state').put({ id: 'app', initialised: true });
      return;
    }
  }
});

// v31 adds the shopping list: `ingredients` (an ingredient's shop group) and `shopping_lists` (what was ticked and added,
// by week). The starting ingredients are stored, and a dish that has no ingredients and still has a starter dish's name
// is given that dish's; every other dish, and every other table, is left as it was. A database created at this version
// gets the same rows from the seed. Only the new tables are listed: Dexie carries the others over.
db.version(31).stores({
  ingredients: 'key',
  shopping_lists: 'week_start',
}).upgrade(async (tx) => {
  await tx.table('ingredients').bulkPut(STARTER_INGREDIENTS);
  const dishes = await tx.table('components').toArray() as ComponentRecord[];
  await tx.table('components').bulkPut(dishes.map(withStarterIngredients).filter((dish, i) => dish !== dishes[i]));
});

// v32 drops `active_plan`, a copy of the running week's plan that nothing reads any more: every week is one saved plan.
// The copy was always saved with its week, except by the oldest versions, so when the week it was saved in has no saved plan
// it is moved there first. Every other table is left as it was.
db.version(32).stores({ active_plan: null }).upgrade(async (tx) => {
  const active = await tx.table('active_plan').get('current') as ActivePlanRecord | undefined;
  const saved = new Date(active?.updated_at ?? NaN);
  if (!active?.plan?.slots?.length || Number.isNaN(saved.getTime())) return;
  const week_start = getISOWeekStart(saved);
  if (await tx.table('saved_plans').where('week_start').equals(week_start).count()) return;
  await tx.table('saved_plans').add({ week_start, slots: active.plan, locks: active.locks ?? {}, created_at: active.updated_at });
});

export { db };
