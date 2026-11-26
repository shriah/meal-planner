// Human-readable text for matchers and scopes, used in rule descriptions and the editor.
import { FIELDS, isLeaf, type Day, type Matcher, type Meal } from '@/planner';
import { fromMatcher, tagGroupOf, type Condition } from './conditions';

export interface Names {
  component?: (id: number) => string | undefined;
  baseCategory?: (id: number) => string | undefined;
  extraCategory?: (id: number) => string | undefined;
  /** A part's name as stored ("Curry"); descriptions lower-case it. */
  part?: (id: number) => string | undefined;
  category?: (id: number) => string | undefined;
  /** The part a category belongs to. */
  categoryPart?: (id: number) => number | undefined;
  /** The first part, which holds every meal's one main dish: a link to it reads "served with", and "only with" its categories is a pairing. */
  firstPart?: number;
  /** Whether a category names a type of dish, read before the noun ("lentil curries"), as the curry types do. */
  categoryIsType?: (id: number) => boolean;
  /** A tag value's name within its group. */
  tag?: (group: number, value: number) => string | undefined;
  /** A tag group's name. */
  tagGroup?: (group: number) => string | undefined;
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: string[], word = 'or') => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${word} ${xs[xs.length - 1]}`);

const PLURAL: Record<string, string> = { base: 'bases', curry: 'curries', subzi: 'subzis', extra: 'extras' };

/** A name as a lower-case plural noun: "Curry" reads "curries", "Extras" stays "extras". */
export function pluralNoun(name: string): string {
  const word = name.toLowerCase();
  if (word.endsWith('s')) return word;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

/** A name as a lower-case singular noun: "Curry" reads "curry", "Extras" reads "extra". */
export function singularNoun(name: string): string {
  const word = name.toLowerCase();
  if (/[^aeiou]ies$/.test(word)) return `${word.slice(0, -3)}y`;
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** The parts as plural nouns ("curries", "extras"); a part it cannot find reads "part #n". */
export const partNames = (ids: readonly unknown[], names: Names): string[] =>
  ids.map((id) => {
    const name = names.part?.(id as number);
    return name === undefined ? `part #${id}` : pluralNoun(name);
  });

/** A `"<group>:<value>"` tag as its value's name, or "tag #g:v" when it cannot be named. */
function tagText(value: unknown, names: Names): string {
  const [group, id] = String(value).split(':').map(Number);
  return names.tag?.(group, id) ?? `tag #${value}`;
}

/** Tag values as "Spice level is Hot" or "Spice level is any of Mild, Hot"; values of other groups are told apart. */
function tagsText(values: readonly unknown[], names: Names): string {
  const byGroup = new Map<number, string[]>();
  for (const v of values) {
    const group = Number(String(v).split(':')[0]);
    byGroup.set(group, [...(byGroup.get(group) ?? []), tagText(v, names)]);
  }
  return [...byGroup].map(([group, vs]) => {
    const name = names.tagGroup?.(group) ?? `tag group #${group}`;
    return vs.length === 1 ? `${name} is ${vs[0]}` : `${name} is any of ${vs.join(', ')}`;
  }).join(' or ');
}

function valueText(field: string, value: unknown, names: Names): string {
  const id = value as number;
  if (field === 'id') return names.component?.(id) ?? `component #${id}`;
  if (field === 'base_category_id') return names.baseCategory?.(id) ?? `base category #${id}`;
  if (field === 'extra_category_id') return names.extraCategory?.(id) ?? `extra category #${id}`;
  if (field === 'category') return names.category?.(id) ?? `category #${id}`;
  if (field === 'part') return names.part?.(id) ?? `part #${id}`;
  if (field === 'tags') return tagText(value, names);
  return String(value);
}

const values = (c: Condition, names: Names) => c.values.map((v) => valueText(c.field, v, names));

/** Words before the noun ("non-veg south-indian"), qualifiers after it ("with fish"). */
function words(c: Condition, names: Names): { adjective?: string; qualifier?: string } {
  const v = list(values(c, names));
  switch (c.field) {
    case 'category':
      // A category naming a type of dish reads like one ("lentil curries"); any other like a base category.
      if (c.values.length === 0 || !c.values.every((id) => names.categoryIsType?.(id as number))) {
        return { qualifier: `${c.negate ? 'outside' : 'in'} the ${v} ${c.values.length > 1 ? 'categories' : 'category'}` };
      }
      return c.negate ? { qualifier: `that are not ${v}` } : { adjective: v };
    case 'dietary_tags':
    case 'regional_tags':
    case 'curry_category':
      return c.negate ? { qualifier: `that are not ${v}` } : { adjective: v };
    case 'protein_tag':
      return { qualifier: `${c.negate ? 'without' : 'with'} ${v}` };
    case 'base_category_id':
    case 'extra_category_id':
      return { qualifier: `${c.negate ? 'outside' : 'in'} the ${v} ${c.values.length > 1 ? 'categories' : 'category'}` };
    case 'occasion_tags':
      return { qualifier: `${c.negate ? 'not tagged' : 'tagged'} ${v}` };
    case 'frequency':
      return { qualifier: `${c.negate ? 'not marked' : 'marked'} ${v}` };
    case 'componentType':
      return { qualifier: `except ${list(c.values.map((t) => PLURAL[String(t)] ?? String(t)))}` };
    case 'part':
      return { qualifier: `except ${list(partNames(c.values, names))}` };
    case 'id':
      return { qualifier: `other than ${list(values(c, names), 'and')}` };
    case 'tags': {
      // One group's values (`fromMatcher` reads no other): "whose Spice level is Hot", "is not Mild or Hot".
      if (c.values.length === 0) return {};
      const group = tagGroupOf(c.values[0]);
      const name = names.tagGroup?.(group) ?? `tag group #${group}`;
      const vs = values(c, names);
      if (c.negate) return { qualifier: `whose ${name} is not ${list(vs)}` };
      return { qualifier: `whose ${name} is ${vs.length === 1 ? vs[0] : `any of ${vs.join(', ')}`}` };
    }
  }
}

/** Describe conditions that must all hold, as one noun phrase. */
function phrase(conditions: Condition[], names: Names): string {
  const type = conditions.find((c) => (c.field === 'componentType' || c.field === 'part') && !c.negate);
  const named = conditions.find((c) => c.field === 'id' && !c.negate);
  const rest = conditions.filter((c) => c !== type && c !== named);
  const typeNouns = (t: Condition) => (t.field === 'part' ? partNames(t.values, names) : t.values.map((v) => PLURAL[String(v)] ?? String(v)));
  const noun = named ? list(values(named, names)) : type ? list(typeNouns(type)) : 'dishes';
  const adjectives: string[] = [];
  const qualifiers: string[] = [];
  for (const c of rest) {
    const p = words(c, names);
    if (p.adjective) adjectives.push(p.adjective);
    if (p.qualifier) qualifiers.push(p.qualifier);
  }
  return [adjectives.join(' '), noun, qualifiers.join(' and ')].filter(Boolean).join(' ');
}

/** "non-veg curries with fish", "Poori", "bases in the Rice-based category", "any dish". */
export function describeMatcher(m: Matcher, names: Names = {}): string {
  const group = fromMatcher(m);
  if (group) {
    if (group.conditions.length === 0) return 'any dish';
    return group.join === 'all'
      ? phrase(group.conditions, names)
      : list(group.conditions.map((c) => phrase([c], names)));
  }
  return structural(m, names);
}

/** Literal fallback for matchers the flat model cannot express. */
function structural(m: Matcher, names: Names): string {
  if (isLeaf(m)) {
    const vs = (Array.isArray(m.value) ? m.value : [m.value]).map((v) => valueText(m.field, v, names));
    if (m.field === 'id') return m.op === 'neq' ? `anything but ${vs.join(' or ')}` : vs.join(' or ');
    if (m.field === 'tags') {
      const text = tagsText(vs.length === 0 ? [] : (Array.isArray(m.value) ? m.value : [m.value]), names);
      return m.op === 'hasAll' && vs.length > 1 ? text.replace(/ is any of /g, ' includes all of ') : text;
    }
    const label = FIELDS[m.field].label.toLowerCase();
    if (m.op === 'neq') return `${label} is not ${vs.join(' or ')}`;
    return `${label} ${m.op === 'hasAll' ? 'includes' : 'is'} ${vs.join(m.op === 'hasAll' ? ' and ' : ' or ')}`;
  }
  if ('all' in m) return m.all.length === 0 ? 'any dish' : m.all.map((x) => wrap(x, names)).join(' and ');
  if ('any' in m) return m.any.length === 0 ? 'nothing' : m.any.map((x) => wrap(x, names)).join(' or ');
  return `not (${structural(m.not, names)})`;
}
const wrap = (m: Matcher, names: Names) => (isLeaf(m) || 'not' in m ? structural(m, names) : `(${structural(m, names)})`);

/** " on Friday or Saturday at lunch", or "" when unrestricted. */
export function describeScope(scope: { days?: readonly Day[]; meals?: readonly Meal[] } | undefined): string {
  const out: string[] = [];
  if (scope?.days?.length) out.push(`on ${list(scope.days.map(titleCase))}`);
  if (scope?.meals?.length) out.push(`at ${list([...scope.meals])}`);
  return out.length ? ` ${out.join(' ')}` : '';
}

/**
 * The condition of a conditional link: "the curry is Sambar or Rasam and the subzi is Beans Poriyal". Keyed by part id,
 * read in part id order; a part it cannot name reads "part #n".
 */
export function describeWhen(when: Readonly<Record<number, readonly number[]>>, name: (id: number) => string, names: Pick<Names, 'part'> = {}): string {
  return whenParts(when)
    .map(([part, ids]) => {
      const partName = names.part?.(part);
      return `the ${partName === undefined ? `part #${part}` : singularNoun(partName)} is ${list(ids.map(name))}`;
    })
    .join(' and ');
}

/** The parts a link's condition names, with their dishes, in part id order; empty parts left out. */
export function whenParts(when: Readonly<Record<number, readonly number[]>> | undefined): [number, number[]][] {
  return Object.entries(when ?? {})
    .map(([part, ids]): [number, number[]] => [Number(part), [...ids]])
    .filter(([, ids]) => ids.length > 0)
    .sort((a, b) => a[0] - b[0]);
}
