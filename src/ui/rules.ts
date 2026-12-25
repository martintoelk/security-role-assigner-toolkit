/**
 * The rules of the Mirror design, without any screen. Same file in every web tool: change it in the design, not here.
 *
 * On one side is what can be given (roles, connections), on the other who can have it (teams, users, forms, flows).
 * A row of the table "who" is a map from what it has to the parts it has it from, such as business units.
 */
export type Side = "what" | "who";

/** Where something comes from, such as ids of business units. Without such a choice it is ON. Never empty. */
export type Parts = readonly string[];
export const ON: Parts = [""];

/** What one team, form or flow has: id of the role or connection, and its parts. */
export type Row = ReadonlyMap<string, Parts>;
/** By id of the team, form or flow. */
export type Rows = ReadonlyMap<string, Row>;

export interface Item {
    id: string;
    name: string;
    /** One of them in lower case, such as "team" or "form". */
    one: string;
    /** What the filter and the tree sort by, such as the business unit or the table. */
    group?: string;
    /**
     * The business unit of a role, where the same role is in the list once for each of them. Stands beside the name in the
     * lists, and in brackets after it everywhere else.
     */
    from?: string;
    /** Only in the tree: the apps it is in. */
    places?: readonly string[];
    /** How many people it stands for. */
    people?: number;
    /** A warning that always stands beside the name, such as "not allowed". */
    mark?: string;
    /** Says something there that is no warning, such as "fallback form". A mark goes first. */
    hint?: string;
    /** Stays on top however the list is sorted, such as "Everyone". */
    isFirst?: boolean;
}

type HasId = { id: string };

export interface Rules {
    /** What a row has after a tick. Without it a tick gives or takes just this one. */
    tick?: (row: Row, saved: Row, what: HasId, isOn: boolean, who: HasId) => Row;
    /**
     * What is left of a row after a rebase, where the changes and somebody else's can have led to what no tick could give:
     * "Everyone" beside single roles, or two connections of one connector. Added: what this draft gives and gave.
     */
    settle?: (row: Row, next: Row, added: readonly string[]) => Row;
    /**
     * The parts of something that is new. Must be the own ones, such as the own business unit, because "Same as..." goes by it.
     * Without any part it can't be given.
     */
    fresh?: (who: Item, what: Item) => Parts;
    /**
     * What "Same as..." gives instead of something that the model has, by id. Such as the copy of a role of somebody's own
     * business unit for one that the model has from its own.
     */
    alike?: (who: Item, model: Item, whatId: string) => string;
    /** How many changes these are to the person who confirms them. Without it every part counts. */
    count?: (changes: Change[]) => number;
    /** Two that take each other's place, such as two connections of the same connector. A row that has none of them is left out. */
    isSwap?: (left: Item, right: Item) => boolean;
    /** Two that no row can have at once, such as "Everyone" and a role. They can't be picked together either. Without it isSwap. */
    isApart?: (left: Item, right: Item) => boolean;
}

export interface Change {
    who: Item;
    whatId: string;
    part: string;
    isAdded: boolean;
}

const EMPTY: Row = new Map();
export const rowOf = (rows: Rows, id: string): Row => rows.get(id) ?? EMPTY;
/** The changed rows lie over the saved ones. */
export const wantedRow = (saved: Rows, draft: Rows, id: string): Row => draft.get(id) ?? rowOf(saved, id);

const sameParts = (left: Parts = [], right: Parts = []) => left.every((part) => right.includes(part)) && right.every((part) => left.includes(part));
const sameRow = (left: Row, right: Row) => left.size === right.size && [...left].every(([id, parts]) => sameParts(parts, right.get(id)));

/** The draft with another row in it. A row that is as saved leaves the draft. */
export function withRow(saved: Rows, draft: Rows, id: string, row: Row): Rows {
    const next = new Map(draft);
    if (sameRow(row, rowOf(saved, id))) next.delete(id);
    else next.set(id, row);
    return next;
}

export function tick(rules: Rules, saved: Rows, draft: Rows, who: Item, what: Item, isOn: boolean): Rows {
    const before = rowOf(saved, who.id);
    const row = wantedRow(saved, draft, who.id);
    if (rules.tick) return withRow(saved, draft, who.id, rules.tick(row, before, what, isOn, who));
    const next = new Map(row);
    if (!isOn) next.delete(what.id);
    else if (!next.has(what.id)) {
        const parts = before.get(what.id) ?? rules.fresh?.(who, what) ?? ON;
        if (parts.length) next.set(what.id, parts);
    }
    return withRow(saved, draft, who.id, next);
}

/**
 * Gives every picked one exactly what another one has. From the own business unit of that one becomes from the own one of this one.
 * What is not in the list stays as it is: nobody could see that it goes.
 */
export function same(rules: Rules, saved: Rows, draft: Rows, picked: readonly Item[], model: Item, what: readonly Item[]): Rows {
    const known = new Map(what.map((item) => [item.id, item]));
    const from = [...wantedRow(saved, draft, model.id)];
    return picked.reduce((rows, who) => {
        const row = new Map([...wantedRow(saved, rows, who.id)].filter(([id]) => !known.has(id)));
        for (const [had, parts] of from) {
            if (!known.has(had)) continue;
            const id = rules.alike?.(who, model, had) ?? had;
            const item = known.get(id);
            if (!item) continue;
            const isOwn = rules.fresh && sameParts(parts, rules.fresh(model, known.get(had)!));
            const now = rowOf(saved, who.id).get(id) ?? (isOwn ? rules.fresh!(who, item) : parts);
            if (now.length) row.set(id, now);
        }
        return withRow(saved, rows, who.id, row);
    }, draft);
}

/** Sets the parts of one that is ticked. Without any part it is gone. */
export function withParts(saved: Rows, draft: Rows, who: Item, whatId: string, parts: Parts): Rows {
    const next = new Map(wantedRow(saved, draft, who.id));
    if (parts.length) next.set(whatId, parts);
    else next.delete(whatId);
    return withRow(saved, draft, who.id, next);
}

/**
 * The same changes on newly read rows. Always use it when saved changes: the draft holds whole rows, so with it alone a role
 * that somebody else has given meanwhile would look like one to take away. Rows and roles that are gone are dropped.
 * Where some exclude each other, rules.settle has the last word.
 */
export function rebase(saved: Rows, draft: Rows, next: Rows, isThere: (id: string) => boolean = () => true, rules: Rules = {}): Rows {
    let result: Rows = new Map();
    for (const [id, wanted] of draft) {
        if (!isThere(id)) continue;
        const before = rowOf(saved, id);
        const row = new Map(rowOf(next, id));
        for (const whatId of new Set([...before.keys(), ...wanted.keys()])) {
            if (!isThere(whatId)) continue;
            const [was, now] = [before.get(whatId) ?? [], wanted.get(whatId) ?? []];
            if (sameParts(was, now)) continue;
            const kept = (row.get(whatId) ?? []).filter((part) => now.includes(part) || !was.includes(part));
            const parts = [...kept, ...now.filter((part) => !was.includes(part) && !kept.includes(part))];
            if (parts.length) row.set(whatId, parts);
            else row.delete(whatId);
        }
        const added = [...wanted.keys()].filter((whatId) => !before.has(whatId) && isThere(whatId));
        result = withRow(next, result, id, rules.settle?.(row, rowOf(next, id), added) ?? row);
    }
    return result;
}

/** Everything that differs from what is saved, in the order of the lists. */
export function changesOf(saved: Rows, draft: Rows, who: readonly Item[]): Change[] {
    if (draft.size === 0) return [];
    return who.flatMap((item) => {
        const wanted = draft.get(item.id);
        if (!wanted) return [];
        const before = rowOf(saved, item.id);
        const missing = (from: Row, than: Row, isAdded: boolean) => [...from].flatMap(([whatId, parts]) => parts.filter((part) => !than.get(whatId)?.includes(part)).map((part): Change => ({ who: item, whatId, part, isAdded })));
        return [...missing(wanted, before, true), ...missing(before, wanted, false)];
    });
}

export function countChanges(rules: Rules, changes: readonly Change[]): number {
    if (!rules.count) return changes.length;
    const byWho = new Map<string, Change[]>();
    for (const change of changes) byWho.set(change.who.id, [...(byWho.get(change.who.id) ?? []), change]);
    return [...byWho.values()].reduce((sum, own) => sum + rules.count!(own), 0);
}

/** One row of the side with the ticks, compared with everything that is picked on the other side. */
export interface Fact {
    item: Item;
    /** What each picked one has or gets here. Undefined: nothing. */
    wanted: (Parts | undefined)[];
    before: (Parts | undefined)[];
    /** Something was there before. Decides the group, so that a tick never moves its own row. */
    was: boolean;
    /** How many have a tick, get one and lose one. */
    on: number;
    plus: number;
    less: number;
    /** It stays, but from somewhere else. */
    isMoved: boolean;
}

export function factOf(saved: Rows, draft: Rows, picked: readonly Item[], side: Side, item: Item): Fact {
    const read = (row: (id: string) => Row) => picked.map((lead) => (side === "what" ? row(item.id).get(lead.id) : row(lead.id).get(item.id)));
    const before = read((id) => rowOf(saved, id));
    const wanted = read((id) => wantedRow(saved, draft, id));
    return {
        item,
        wanted,
        before,
        was: before.some(Boolean),
        on: wanted.filter(Boolean).length,
        plus: wanted.filter((parts, index) => parts && !before[index]).length,
        less: before.filter((parts, index) => parts && !wanted[index]).length,
        isMoved: wanted.some((parts, index) => parts && before[index] && !sameParts(parts, before[index])),
    };
}

/** Ticks or unticks one row for all that are picked. A mixed row that is emptied by a click gets its old ticks back with the next one. */
export function toggle(rules: Rules, saved: Rows, draft: Rows, picked: readonly Item[], side: Side, fact: Fact, isOn = fact.on < picked.length): Rows {
    const isRestored = fact.on === 0 && fact.less > 0 && fact.before.some((parts) => !parts);
    return picked.reduce((next, lead, index) => {
        if (isOn && isRestored && !fact.before[index]) return next;
        const [who, what] = side === "what" ? [fact.item, lead] : [lead, fact.item];
        return tick(rules, saved, next, who, what, isOn);
    }, draft);
}

/** Who has each of them now, so that the list can say "4 teams, 1 user". */
export function holders(saved: Rows, draft: Rows, who: readonly Item[]): ReadonlyMap<string, Item[]> {
    const all = new Map<string, Item[]>();
    for (const item of who)
        for (const whatId of wantedRow(saved, draft, item.id).keys()) {
            const known = all.get(whatId);
            if (known) known.push(item);
            else all.set(whatId, [item]);
        }
    return all;
}

/* ---- words ---- */
const PLURALS: Record<string, string> = { person: "people", entry: "entries" };
export const many = (one: string) => PLURALS[one] ?? `${one}s`;
export const plural = (count: number, one: string) => `${count.toLocaleString()} ${count === 1 ? one : many(one)}`;
export const listed = (parts: readonly string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);
/** For a list that can be long: "A, B, C and 11 more". */
export const few = (parts: readonly string[], limit = 5) => (parts.length > limit + 1 ? `${parts.slice(0, limit).join(", ")} and ${(parts.length - limit).toLocaleString()} more` : listed(parts));
/** The name, with what tells it apart from another one of that name. */
export const full = (item: Item) => (item.from ? `${item.name} (${item.from})` : item.name);
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "3 teams and Megan Bowen". Counts only: also a single one is counted instead of named. */
export function tally(items: readonly Item[], { more = "", countsOnly = false } = {}): string {
    const kinds = new Map<string, Item[]>();
    for (const item of items) {
        const own = kinds.get(item.one);
        if (own) own.push(item);
        else kinds.set(item.one, [item]);
    }
    return listed([...kinds].map(([one, own]) => (countsOnly ? plural(own.length, one) : own.length === 1 ? full(own[0]) : `${own.length.toLocaleString()} ${more}${many(one)}`)));
}
export const people = (items: readonly Item[]) => items.reduce((sum, item) => sum + (item.people ?? 0), 0);
/** "9 people", or who it is if the number is not known. "Up to": somebody can be in two teams, or in a team and stand for themselves. */
export function heads(items: readonly Item[]): string {
    if (items.some((item) => item.people === undefined)) return tally(items);
    const isExact = items.length < 2 || items.every((item) => item.one === "user");
    return `${isExact ? "" : "Up to "}${plural(people(items), "person")}`;
}
