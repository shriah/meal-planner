// Problems with a dish's links that the planner would only show as a dish that never appears. They warn; only a
// `blocking` one (a meal that would need two dishes of a part a rule caps at one) also stops saving.
import type { ComponentRecord } from '@/types/component';
import type { PlannerPart } from '@/planner';
import { appSingleParts, convertedPartIds, type LegacyParts } from './legacy-parts';
import type { Names } from './describe';
import { listValues, scopeText } from './link-text';
import { readLink, ruleDays, ruleMeals, sameTarget, type DishLink } from './owned';
import { cappedParts, type RuleRecord } from './record';

export interface LinkWarning { link: number; message: string; blocking?: boolean }

const unscoped = (l: DishLink) => !l.scope?.days?.length && !l.scope?.meals?.length;

/**
 * What these checks are about: the parts a meal holds one dish of (the capped ones after the first). A part is capped
 * when a stored cap rule says so, or, until Stage 5, when it is the Curry or Subzi part (`appSingleParts`), which the app
 * keeps single whatever the rules say. A part that is not the first and is not capped holds many dishes.
 */
interface Roles {
  parts: readonly PlannerPart[];
  first: number;
  capped: ReadonlySet<number>;
  legacy?: LegacyParts;
  /** The lower-cased part name, as messages say it ("a meal holds one curry"). */
  name: (part: number) => string;
  /** A dish's part: its own, or its type's converted part for a dish saved without one. */
  partOf: (d: ComponentRecord) => number | undefined;
  /** A part's place in the meal; a lower number is higher up. */
  place: (part: number) => number;
}
/**
 * The parts after the first that a meal holds one dish of: those a stored cap rule caps (`cappedParts`), and until Stage 5
 * the Curry and Subzi parts (`appSingleParts`). `parts` are in meal order.
 */
export function singleParts(parts: readonly PlannerPart[], rules: readonly RuleRecord[]): Set<number> {
  const legacy = convertedPartIds(parts);
  const capped = new Set([...cappedParts(rules, { list: parts, ...(legacy && { legacy }) }), ...appSingleParts(parts)]);
  if (parts.length > 0) capped.delete(parts[0].id);
  return capped;
}

function rolesOf(parts: readonly PlannerPart[], rules: readonly RuleRecord[]): Roles | undefined {
  if (parts.length === 0) return undefined;
  const legacy = convertedPartIds(parts);
  const first = parts[0].id;
  const capped = singleParts(parts, rules);
  return {
    parts, first, capped, legacy,
    name: (part) => (parts.find((p) => p.id === part)?.name ?? `part ${part}`).toLowerCase(),
    partOf: (d) => d.part_id ?? (d.componentType && legacy?.[d.componentType]),
    place: (part) => parts.findIndex((p) => p.id === part),
  };
}

/** A link that brings a side: a comes link, to any part but the first. */
const bringsSide = (l: DishLink, r: Roles) => l.mode === 'comes' && l.target.part !== r.first;
/** An unscoped Always "comes with" link that brings a dish of the capped part `role`, waiting or not for the meal's other dishes. */
const alwaysComes = (l: DishLink | undefined, role: number, r: Roles): l is DishLink =>
  l !== undefined && bringsSide(l, r) && l.strength === 'always' && unscoped(l) && l.values.length > 0 && l.target.part === role;
/** An unscoped Always "comes with" link that brings a dish of `role` with no condition: one that must hold in every meal. */
const alwaysBrings = (l: DishLink | undefined, role: number, r: Roles): l is DishLink => alwaysComes(l, role, r) && !l.when;
/** The dishes a link waits for in one part. */
const waitsIn = (l: DishLink, part: number) => l.when?.[part];
/** Whether a link brings its dish in every meal with this dish: it waits for nothing, or only for dishes of its part that include it. */
const bringsWithDish = (l: DishLink, dish: number, dishPart: number) =>
  !l.when || (Object.keys(l.when).every((part) => Number(part) === dishPart || !l.when![Number(part)].length) && (waitsIn(l, dishPart) ?? []).includes(dish));
/** Whether two conditional links can hold in one meal: every part both name shares a dish. */
const canMeet = (a: DishLink, b: DishLink) => [...new Set([...Object.keys(a.when ?? {}), ...Object.keys(b.when ?? {})])].map(Number).every((part) => {
  const x = waitsIn(a, part), y = waitsIn(b, part);
  return !x?.length || !y?.length || x.some((id) => y.includes(id));
});
/** Every capped part but `part`. */
const otherCapped = (part: number, r: Roles) => [...r.capped].filter((p) => p !== part);

type Lookup = { dishes: readonly ComponentRecord[]; rules: readonly RuleRecord[]; parts: readonly PlannerPart[] };

/** The library dishes a link points at, other than the dish itself. */
function chosenDishes(link: DishLink, selfId: number | undefined, dishes: readonly ComponentRecord[], r: Roles): ComponentRecord[] {
  const has = (v: unknown) => link.values.includes(v as never);
  return dishes.filter((d) => {
    if (d.id === selfId) return false;
    if (link.target.kind === 'dish') return has(d.id);
    return r.partOf(d) === link.target.part && has(d.category_id);
  });
}

export function linkWarnings(
  self: { id?: number; name?: string; part_id?: number; category_id?: number },
  links: readonly DishLink[],
  lookup: Lookup,
  names: Names = {},
): LinkWarning[] {
  const out: LinkWarning[] = [];
  const roles = rolesOf(lookup.parts, lookup.rules);
  // Nothing is known about the dish's place in the meal until it has a part.
  if (!roles || self.part_id === undefined) return out;
  const r = roles;
  const selfPart = self.part_id;
  const mine = (self.name ?? '').trim() || 'this dish';
  const rules = lookup.rules.filter((rule) => rule.enabled);
  const ownedBy = (id: number | undefined) => rules.filter((rule) => rule.owner_component_id === id);
  const read = (rule: RuleRecord) => readLink(rule, r.parts);
  const chosen = (link: DishLink, owner: number | undefined) => chosenDishes(link, owner, lookup.dishes, r);

  // Side dishes always served with this base, by their own stored links.
  const firstCategory = self.category_id ?? lookup.dishes.find((d) => d.id === self.id)?.category_id;
  const servedOnMe = self.id === undefined || selfPart !== r.first ? [] : lookup.dishes.filter((d) => d.id !== self.id && r.partOf(d) !== r.first).filter((d) =>
    ownedBy(d.id).some((rule) => {
      const l = read(rule);
      return l?.mode === 'serve' && l.target.part === r.first && l.strength === 'always' && unscoped(l)
        && ((l.target.kind === 'dish' && l.values.includes(self.id!)) || (l.target.kind === 'category' && firstCategory != null && l.values.includes(firstCategory)));
    }));
  const comesIds = (l: DishLink) => new Set(chosen(l, self.id).map((d) => d.id));

  links.forEach((link, i) => {
    if (link.values.length === 0) return;

    if (bringsSide(link, r) && link.strength === 'always' && unscoped(link)) {
      const role = link.target.part;
      const mineIds = comesIds(link);
      if (r.capped.has(role)) {
        // A meal holds one dish of a capped part, so these always-comes links must share a dish to both hold. A link that
        // waits for a curry meets the plain ones in every meal with that curry, and another waiting one where both can
        // hold; it carries the clash, and two plain links or two waiting ones leave it to the later one.
        const earlier = links.find((o, j) => {
          if (j === i || !alwaysComes(o, role, r)) return false;
          if (link.when ? (o.when && (j > i || !canMeet(link, o))) : (o.when || j > i)) return false;
          const theirs = comesIds(o);
          return theirs.size > 0 && mineIds.size > 0 && ![...theirs].some((id) => mineIds.has(id));
        });
        if (earlier) out.push({ link: i, blocking: true, message: `${mine} already always comes with ${listValues(earlier, names)}, and a meal holds one ${r.name(role)}.` });
        // Another dish always served with this base leaves no room for the ones this link names.
        const other = mineIds.size === 0 ? undefined : servedOnMe.find((d) => r.partOf(d) === role && !mineIds.has(d.id));
        if (other) out.push({ link: i, blocking: true, message: `${other.name} is always served with ${mine}, which leaves no room for ${listValues(link, names)}, and a meal holds one ${r.name(role)}.` });
        // A dish among the chosen ones that is always served with it makes the others unreachable.
        const narrowing = link.when ? undefined : servedOnMe.find((d) => r.partOf(d) === role && mineIds.has(d.id));
        if (narrowing && mineIds.size > 1) {
          const rest = lookup.dishes.filter((d) => mineIds.has(d.id) && d.id !== narrowing.id).map((d) => d.name);
          out.push({ link: i, message: `${narrowing.name} is always served with ${mine}, so ${rest.length > 1 ? `${rest.slice(0, -1).join(', ')} and ${rest[rest.length - 1]}` : rest[0]} will never be picked. Remove that link on ${narrowing.name} to let ${rest.length > 1 ? 'any' : 'either'} come.` });
        }
      }
    }

    if (link.mode === 'with' || link.mode === 'serve') {
      const other = links.find((l) => l.mode === 'never' && sameTarget(l.target, link.target));
      const clash = other ? link.values.filter((v) => other.values.includes(v)) : [];
      if (clash.length > 0) {
        const said = clash.map((v) => listValues({ ...link, values: [v] }, names));
        const both = link.mode === 'serve' ? 'both served with and ruled out' : 'both allowed and ruled out';
        const text = `${said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]} are` : `${said[0]} is`} ${both}.`;
        out.push({ link: i, message: text.charAt(0).toUpperCase() + text.slice(1) });
      }
    }

    // A meal holds one dish of a capped part, so two of them always served with the same first-part dish cannot both be.
    if (link.mode === 'serve' && link.target.part === r.first && link.strength === 'always' && r.capped.has(selfPart)) {
      for (const d of lookup.dishes) {
        if (d.id === self.id || r.partOf(d) !== selfPart) continue;
        const shared = ownedBy(d.id).flatMap((rule) => {
          const theirs = read(rule);
          return theirs?.mode === 'serve' && theirs.strength === 'always' && sameTarget(theirs.target, link.target)
            ? theirs.values.filter((v) => link.values.includes(v)) : [];
        });
        if (shared.length === 0) continue;
        out.push({ link: i, blocking: true, message: `${d.name} is already always served with ${listValues({ ...link, values: [...new Set(shared)] }, names)}, and a meal holds one ${r.name(selfPart)}.` });
        break;
      }
      // A base that always comes with other dishes of this kind leaves no room for this one.
      const taken = chosen(link, self.id).filter((b) => r.partOf(b) === r.first).flatMap((b) =>
        ownedBy(b.id).flatMap((rule) => {
          const theirs = read(rule);
          if (!theirs || !bringsSide(theirs, r) || theirs.strength !== 'always' || theirs.when || !unscoped(theirs) || theirs.target.part !== selfPart) return [];
          const ids = chosen(theirs, b.id);
          return ids.length > 0 && !ids.some((d) => d.id === self.id) ? [{ b, theirs }] : [];
        }));
      if (taken.length > 0 && unscoped(link)) {
        out.push({ link: i, blocking: true, message: `${taken[0].b.name} always comes with ${listValues(taken[0].theirs, names)}, which leaves no room for ${mine}, and a meal holds one ${r.name(selfPart)}.` });
      }
    }

    // A link that waits for a curry or subzi leaves the dish free in every other meal.
    if ((link.mode !== 'with' && link.mode !== 'comes') || link.strength !== 'always' || link.when) return;
    const usable = chosen(link, self.id).filter((d) => !ownedBy(d.id).some((rule) => rule.spec.template === 'exclude'));
    if (usable.length === 0) {
      const listed = listValues(link, names);
      out.push({ link: i, message: link.target.kind === 'dish'
        ? `None of ${listed} can be planned, so ${mine} would never be planned.`
        : `No dish in ${listed} can be planned, so ${mine} would never be planned.` });
      return;
    }

    const scope = link.scope;
    const meals = scope?.meals?.length ? scope.meals : undefined;
    const days = scope?.days?.length ? scope.days : undefined;
    const hidden = (pick: (rule: RuleRecord) => readonly string[] | undefined, wanted: readonly string[] | undefined) =>
      wanted !== undefined && usable.every((d) => {
        const allowed = ownedBy(d.id).map(pick).find((v) => v !== undefined);
        return allowed !== undefined && !allowed.some((v) => wanted.includes(v));
      });
    const noMeals = hidden(ruleMeals, meals);
    const noDays = hidden(ruleDays, days);
    if (noMeals || noDays) {
      const text = scopeText({ scope: { ...(noDays && { days }), ...(noMeals && { meals }) } }).replace(/^, /, '');
      if (text) out.push({ link: i, message: `None of these are planned ${text}.` });
    }
  });
  out.push(...mealClashes({ id: self.id, part: selfPart }, links, lookup, names, mine, r));
  return out;
}

/**
 * Clashes across one meal that the form can see: a dish always brings a dish of one capped part that itself always brings a
 * dish of another capped part other than the ones the dish always brings, and, from the brought dish's own form,
 * a dish that always brings only this dish and also one of another part this dish's link leaves no room for. A meal holds one of each.
 */
function mealClashes(
  self: { id?: number; part: number },
  links: readonly DishLink[],
  lookup: Lookup,
  names: Names,
  mine: string,
  r: Roles,
): LinkWarning[] {
  const out: LinkWarning[] = [];
  const rules = lookup.rules.filter((rule) => rule.enabled);
  const read = (rule: RuleRecord) => readLink(rule, r.parts);
  const brings = (owner: number, role: number) =>
    rules.filter((rule) => rule.owner_component_id === owner).map(read).filter((l): l is DishLink => alwaysBrings(l, role, r));
  const ids = (l: DishLink, owner: number | undefined) => new Set(chosenDishes(l, owner, lookup.dishes, r).map((d) => d.id));
  // A link whose dishes are all gone brings nothing, so it leaves room for anything.
  const crowds = (theirs: DishLink, owner: number | undefined, room: Set<number>) => {
    const t = ids(theirs, owner);
    return t.size > 0 && ![...t].some((id) => room.has(id));
  };

  // On the dish's own form: link `a` brings a dish of one role, link `b` a dish of the other. The later one carries it.
  links.forEach((a, i) => {
    for (const role of r.capped) {
      if (!alwaysBrings(a, role, r)) continue;
      for (const other of otherCapped(role, r)) {
      const candidates = chosenDishes(a, self.id, lookup.dishes, r);
      if (candidates.length === 0) continue;
      links.forEach((b, j) => {
        if (j === i || !alwaysBrings(b, other, r)) return;
        const room = ids(b, self.id);
        if (room.size === 0) return;
        // Ruled out only when every dish `a` may bring leaves no room; otherwise the planner picks one that does.
        const forced = candidates.map((c) => ({ c, theirs: brings(c.id, other).find((m) => crowds(m, c.id, room)) }));
        if (!forced.every((f) => f.theirs)) return;
        const said = forced.length === 1
          ? `${forced[0].c.name} always comes with ${listValues(forced[0].theirs!, names)}`
          : `${forced.slice(0, -1).map((f) => f.c.name).join(', ')} and ${forced[forced.length - 1].c.name} each always come with another ${r.name(other)}`;
        out.push({ link: Math.max(i, j), blocking: true, message: `${said}, which leaves no room for ${listValues(b, names)}, and a meal holds one ${r.name(other)}.` });
      });
      }
    }
  });

  // On the form of a dish of a capped part: a dish that always brings only this one, and also always brings a dish of another capped part.
  if (self.id === undefined || !r.capped.has(self.part)) return out;
  const owners = lookup.dishes.filter((d) => d.id !== self.id && brings(d.id, self.part).some((l) => {
    const t = ids(l, d.id);
    return t.size === 1 && t.has(self.id!);
  }));
  for (const other of otherCapped(self.part, r)) {
    // Such a dish's meals all hold this dish, so its links waiting for it bring their dish there too, when this part sits above theirs.
    const bringsHere = (owner: number) => r.place(self.part) > r.place(other) ? brings(owner, other) : rules
      .filter((rule) => rule.owner_component_id === owner).map(read)
      .filter((l): l is DishLink => alwaysComes(l, other, r) && bringsWithDish(l, self.id!, self.part));
    links.forEach((link, i) => {
      if (!alwaysBrings(link, other, r)) return;
      const room = ids(link, self.id);
      if (room.size === 0) return;
      for (const owner of owners) {
        const theirs = bringsHere(owner.id).find((l) => crowds(l, owner.id, room));
        if (!theirs) continue;
        out.push({ link: i, blocking: true, message: `${owner.name} always comes with ${mine} and with ${listValues(theirs, names)}, which leaves no room for ${listValues(link, names)}, and a meal holds one ${r.name(other)}.` });
        break;
      }
    });
  }
  return out;
}
