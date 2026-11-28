// Local, no-LLM retrieval: picks the small slice of the user's data relevant to a chat message.
import { cappedParts, describeSpec, libraryNames, parseSpec, specReferences, HAND_TEMPLATE_IDS, type Names, type TemplateId } from '@/rules';
import { convertedPartIds } from '@/rules/legacy-parts';
import { dishesWithParts } from '@/db/parts';
import type { PlanningInput } from '@/services/plan-generation';
import type { ComponentRecord } from '@/types/component';
import type { WeeklyPlan } from '@/types/plan';
import type { TagGroupRecord } from '@/types/tags';
import { MAX_LIST_ITEMS } from './limits';

export interface AssistantData extends PlanningInput {
  /** The tag groups, whose names and values a drafted dish's tags are given by. */
  tagGroups: TagGroupRecord[];
  plan?: WeeklyPlan;
}

export interface Slice {
  dishes: { id: number; name: string; part: string }[];
  rules: { id: number; name: string; description: string; enabled: boolean; ownerComponentId?: number }[];
  summary: {
    categories: string[];
    /** Every tag group in order with its values, by id and name (a `tags` leaf is `"<group id>:<value id>"`); `multiple` = a dish may carry several of its values. */
    tagGroups: { id: number; name: string; multiple: boolean; values: { id: number; name: string }[] }[];
    /** Every part in meal order, with its categories (a Curry part's are its curry types): the ids rules name. */
    parts: { id: number; name: string; /** A meal holds one dish of it: an enabled "At most one … per meal" rule covers it. */ capped: boolean; categories: { id: number; name: string }[] }[];
    dishCount: number;
    ruleCount: number;
    templates: TemplateId[];
  };
  mentionsAnything: boolean;
}

const MIN_WORD = 3;
const STOP_WORDS = new Set(['the', 'and', 'with', 'for', 'why', 'not', 'any', 'can', 'are', 'does', 'how']);

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
/** A tag value that says "no tag" and so is not a word to look for. */
const isNone = (name: string) => norm(name) === 'none';
// Letters, combining marks (Devanagari and Tamil vowel signs) and digits in any script.
const words = (s: string) => norm(s).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole-word (or whole-phrase) occurrence, so "rice" does not match "price". */
const contains = (text: string, phrase: string) =>
  phrase !== '' && new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${escape(phrase)}($|[^\\p{L}\\p{M}\\p{N}])`, 'u').test(text);

/** Base and extra categories only: curry types are stored as categories too, but are not categories to the user. */
const userCategories = (data: AssistantData) => data.categories.filter((c) => c.kind !== 'curry');

function matchLibrary(message: string, data: AssistantData) {
  const text = norm(message);
  const messageWords = new Set(words(message).filter((w) => w.length >= MIN_WORD && !STOP_WORDS.has(w)));

  const categoryIds = new Set(userCategories(data).filter((c) => contains(text, norm(c.name))).map((c) => c.id));
  // Tag values by group: a dish's own tags are looked up by value name, so values the user made are found too.
  const namedInText = new Set(data.tagGroups.flatMap((g) => g.values.filter((v) => !isNone(v.name) && contains(text, norm(v.name))).map((v) => `${g.id}:${v.id}`)));

  // 3 = whole name, 2 = a word of the name, 1 = tag or category. Higher scores are kept first when capped.
  const score = (c: ComponentRecord): number => {
    const name = norm(c.name);
    if (contains(text, name)) return 3;
    if (words(name).some((w) => messageWords.has(w))) return 2;
    if (data.tagGroups.some((g) => (c.tags?.[g.id] ?? []).some((v) => namedInText.has(`${g.id}:${v}`)))) return 1;
    const cats = [c.category_id, c.base_category_id, c.extra_category_id];
    return cats.some((cat) => cat != null && categoryIds.has(cat)) ? 1 : 0;
  };
  const matched = data.library
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);

  return { matched, matchedIds: new Set(matched.map((x) => x.c.id)), categoryIds, messageWords };
}

/** Every library dish matching the message, best match first (uncapped). */
export function searchLibrary(message: string, data: AssistantData): ComponentRecord[] {
  return matchLibrary(message, data).matched.map((x) => x.c);
}

export function namesFor(data: AssistantData): Names {
  return libraryNames({ dishes: data.library, categories: data.categories, parts: data.parts, tagGroups: data.tagGroups });
}

/** A dish's part, by name. */
const partName = (data: AssistantData, partId: number | undefined): string =>
  data.parts.find((p) => p.id === partId)?.name ?? '(no part)';

function partsSummary(data: AssistantData): Slice['summary']['parts'] {
  const sorted = [...data.parts].sort((a, b) => a.position - b.position);
  const legacy = convertedPartIds(sorted);
  const capped = cappedParts(data.rules, { list: sorted, ...(legacy && { legacy }) });
  return sorted
    .map((p) => ({
      id: p.id,
      name: p.name,
      capped: capped.has(p.id),
      categories: data.categories.filter((c) => c.part_id === p.id).map((c) => ({ id: c.id, name: c.name })),
    }));
}

export function buildSlice(message: string, data: AssistantData): Slice {
  const { matched, matchedIds, categoryIds, messageWords } = matchLibrary(message, data);
  const names = namesFor(data);

  // 0 = owned by a matched dish, 1 = refers to one, 2 = refers to a matched category, 3 = named in the message.
  const rank = (r: AssistantData['rules'][number]): number => {
    if (r.owner_component_id != null && matchedIds.has(r.owner_component_id)) return 0;
    const parsed = parseSpec(r.spec);
    if (parsed.ok) {
      const refs = specReferences(parsed.spec);
      if (refs.components.some((id) => matchedIds.has(id))) return 1;
      if (refs.categories.some((id) => categoryIds.has(id))) return 2;
    }
    return words(r.name).some((w) => messageWords.has(w)) ? 3 : -1;
  };
  const matchedRules = data.rules
    .map((r) => ({ r, k: rank(r) }))
    .filter((x) => x.k >= 0)
    .sort((a, b) => a.k - b.k);

  const dishes = dishesWithParts(matched.slice(0, MAX_LIST_ITEMS).map(({ c }) => c), data.parts).map((c) => ({ id: c.id, name: c.name, part: partName(data, c.part_id) }));
  const rules = matchedRules.slice(0, MAX_LIST_ITEMS).map(({ r }) => {
    const parsed = parseSpec(r.spec);
    return {
      id: r.id,
      name: r.name,
      description: parsed.ok ? describeSpec(parsed.spec, names) : '',
      enabled: r.enabled,
      ...(r.owner_component_id != null ? { ownerComponentId: r.owner_component_id } : {}),
    };
  });

  return {
    dishes,
    rules,
    summary: {
      categories: userCategories(data).map((c) => c.name),
      parts: partsSummary(data),
      tagGroups: [...data.tagGroups].sort((a, b) => a.position - b.position).map((g) => ({ id: g.id, name: g.name, multiple: g.multiple, values: g.values.map((v) => ({ id: v.id, name: v.name })) })),
      dishCount: data.library.length,
      ruleCount: data.rules.length,
      templates: HAND_TEMPLATE_IDS,
    },
    mentionsAnything: matched.length > 0 || matchedRules.length > 0,
  };
}
