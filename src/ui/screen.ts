import type { Side } from "./rules";

export interface Screen {
    readonly side?: Side;
    readonly picked: readonly string[];
    readonly anchor?: string;
    readonly tab: string;
    readonly find: Readonly<Record<Side, string>>;
    readonly group: string;
    readonly kind: string;
    readonly state: string;
    readonly sort: Readonly<Record<Side, Sort>>;
    readonly folded: ReadonlySet<string>;
    readonly limit: Readonly<Record<Side, number>>;
    readonly first: Readonly<Record<Side, number>>;
    readonly active: Readonly<Partial<Record<Side, string>>>;
    readonly open?: Open;
}

export interface Sort {
    readonly header: string;
    readonly isDown: boolean;
}

export type Filter = "group" | "state" | `scope-${Side}-${string}`;
export type Open =
    | { type: "menu"; from: string; kind: Filter | "parts" | "discard"; item?: string }
    | { type: "finder"; kind: "all" | "copy" | Filter };

export interface Lists {
    isBlank: boolean;
    what: readonly string[];
    tabs: readonly { id: string; items: readonly string[]; groups: readonly string[] }[];
    kinds: readonly string[];
    states: readonly string[];
    scopes: readonly string[];
    canCopy: boolean;
    hasChanges: boolean;
    /** Whether a row has a tick with parts to choose, for what is picked. */
    hasParts: (id: string, side: Side, picked: readonly string[]) => boolean;
    /** Two of "what" that take each other's place. */
    isApart?: (left: string, right: string) => boolean;
}

export type ScreenEvent =
    | { type: "picked"; side: Side; id: string; how: "one" | "more" | "range"; shown: readonly string[]; from?: string }
    | { type: "asked"; side: Side; ids: readonly string[]; tab?: string }
    | { type: "restarted" }
    | { type: "switched"; tab: string }
    | { type: "searched"; side: Side; text: string }
    | { type: "filtered"; by?: "group" | "kind" | "state"; value: string }
    | { type: "cleared"; side: Side }
    | { type: "sorted"; side: Side; header: string }
    | { type: "folded"; key: string }
    | { type: "foldedAll"; keys: readonly string[] }
    | { type: "moved"; side: Side; to: string }
    | { type: "grown"; side: Side; total: number; isUp?: boolean }
    | { type: "reached"; side: Side; at: number; fromTop?: boolean }
    | { type: "opened"; open: Open }
    | { type: "closed" };

export const PAGE = 300;
const atTop = (screen: Screen, side: Side) => ({ limit: { ...screen.limit, [side]: PAGE }, first: { ...screen.first, [side]: 0 } });
const BY_NAME: Sort = { header: "", isDown: false };
export const START: Screen = { picked: [], tab: "", find: { what: "", who: "" }, group: "", kind: "", state: "", sort: { what: BY_NAME, who: BY_NAME }, folded: new Set(), limit: { what: PAGE, who: PAGE }, first: { what: 0, who: 0 }, active: {} };

export const other = (side: Side): Side => (side === "what" ? "who" : "what");
/** Whether a side is a list to pick from. Otherwise it has the ticks. Before anything is picked both are. */
export const isChoice = (side: Side, lead: Side | undefined) => lead === undefined || lead === side;
/** The id of a row on the page. */
export const dom = (side: Side, id: string) => `${side}-${id}`;
const idsOf = (lists: Lists, side: Side, tab: string) => (side === "what" ? lists.what : (lists.tabs.find((one) => one.id === tab)?.items ?? []));

/** Those that can be picked together, starting with the one that was clicked. */
function together(lists: Lists, side: Side, ids: readonly string[], first: string): readonly string[] {
    const { isApart } = lists;
    if (side === "who" || !isApart) return ids;
    const kept = [first];
    for (const id of ids) if (id !== first && !kept.some((one) => isApart(one, id))) kept.push(id);
    return ids.filter((id) => kept.includes(id));
}

/** What is left of the screen with these lists. They can have changed since the last event. */
export function fit(screen: Screen, lists: Lists): Screen {
    const isTab = lists.tabs.some((one) => one.id === screen.tab);
    const tab = isTab ? screen.tab : (lists.tabs[0]?.id ?? "");
    const ids = new Set(screen.side && idsOf(lists, screen.side, tab));
    const picked = screen.picked.every((id) => ids.has(id)) ? screen.picked : screen.picked.filter((id) => ids.has(id));
    const side = picked.length ? screen.side : undefined;
    const { open } = screen;
    const isFilterThere = (kind: string) => (kind === "group" ? true : kind === "state" ? side === "what" && lists.states.length > 0 : lists.scopes.includes(kind));
    const isOpen =
        open &&
        !lists.isBlank &&
        (open.kind === "all" || (open.kind === "discard" ? lists.hasChanges : open.kind === "copy" ? side === "who" && lists.canCopy : open.type === "menu" && open.kind === "parts" ? side !== undefined && open.item !== undefined && lists.hasParts(open.item, side, picked) : isFilterThere(open.kind)));
    const next: Screen = {
        ...screen,
        tab,
        side,
        picked,
        group: lists.tabs.find((one) => one.id === tab)?.groups.includes(screen.group) ? screen.group : "",
        kind: lists.kinds.includes(screen.kind) ? screen.kind : "",
        state: side === "what" && lists.states.includes(screen.state) ? screen.state : "",
        open: isOpen ? open : undefined,
    };
    return (Object.keys(next) as (keyof Screen)[]).every((key) => next[key] === screen[key]) ? screen : next;
}

/** Another selection. Whatever was open belonged to the old one. */
function pick(screen: Screen, side: Side, picked: readonly string[], focus?: string): Screen {
    const lead = picked.length ? side : undefined;
    const isTurned = lead !== screen.side;
    const to = other(side);
    const sortOf = (of: Side) => (isChoice(of, screen.side) === isChoice(of, lead) ? screen.sort[of] : BY_NAME);
    return {
        ...screen,
        side: lead,
        picked,
        open: undefined,
        sort: isTurned ? { what: sortOf("what"), who: sortOf("who") } : screen.sort,
        state: lead === "what" ? screen.state : "",
        ...(isTurned && atTop(screen, to)),
        active: { ...screen.active, ...(isTurned && { [to]: undefined }), ...(focus !== undefined && { [side]: dom(side, focus) }) },
    };
}

function grow(screen: Screen, { side, total, isUp }: Extract<ScreenEvent, { type: "grown" }>): Screen {
    const { first, limit } = screen;
    const more = isUp ? Math.min(PAGE, first[side]) : first[side] + limit[side] < total ? PAGE : 0;
    if (!more) return screen;
    return { ...screen, first: isUp ? { ...first, [side]: first[side] - more } : first, limit: { ...limit, [side]: limit[side] + more } };
}

export function step(before: Screen, event: ScreenEvent, lists: Lists): Screen {
    const screen = fit(before, lists);
    switch (event.type) {
        case "picked": {
            const { side, id, how, shown } = event;
            if (!idsOf(lists, side, screen.tab).includes(id)) return screen;
            const anchor = screen.anchor !== undefined && shown.includes(screen.anchor) ? screen.anchor : (event.from ?? id);
            const [from, to] = [shown.indexOf(anchor), shown.indexOf(id)];
            const isSame = screen.side === side;
            if (how === "range" && from >= 0 && to >= 0 && (isSame || !screen.side)) return pick({ ...screen, anchor }, side, together(lists, side, shown.slice(Math.min(from, to), Math.max(from, to) + 1), id), id);
            const start = { ...screen, anchor: id };
            if (how !== "more" || !isSame) return pick(start, side, [id], id);
            return pick(start, side, screen.picked.includes(id) ? screen.picked.filter((one) => one !== id) : together(lists, side, [...screen.picked, id], id), id);
        }
        case "asked": {
            const { side } = event;
            const asked = event.tab ?? (side === "who" ? lists.tabs.find((one) => event.ids.some((id) => one.items.includes(id)))?.id : undefined);
            const tab = lists.tabs.some((one) => one.id === asked) ? asked! : screen.tab;
            const known = new Set(idsOf(lists, side, tab));
            const ids = event.ids.filter((id) => known.has(id));
            if (!ids.length) return { ...screen, open: undefined };
            const clean = { ...screen, tab, find: START.find, group: "", kind: "", state: "", anchor: ids[0] };
            const next = pick(clean, side, together(lists, side, ids, ids[0]), ids[0]);
            return { ...next, ...atTop(next, side) };
        }
        case "restarted":
            return pick(screen, "what", [], screen.side === "what" ? screen.picked[0] : undefined);
        case "switched": {
            if (event.tab === screen.tab || !lists.tabs.some((one) => one.id === event.tab)) return screen;
            const next: Screen = { ...screen, tab: event.tab, find: { ...screen.find, who: "" }, group: "", sort: { ...screen.sort, who: BY_NAME }, ...atTop(screen, "who"), active: { ...screen.active, who: undefined }, open: undefined };
            return screen.side === "who" ? pick({ ...next, anchor: undefined }, "who", idsOf(lists, "who", event.tab).slice(0, 1)) : next;
        }
        case "searched":
            return { ...screen, find: { ...screen.find, [event.side]: event.text }, ...atTop(screen, event.side) };
        case "filtered":
            return fit({ ...screen, ...(event.by ? { [event.by]: event.value } : atTop(screen, "what")), ...atTop(screen, "who"), open: undefined }, lists);
        case "cleared":
            return { ...screen, find: { ...screen.find, [event.side]: "" }, ...(event.side === "who" && { group: "", kind: "", state: "" }), ...atTop(screen, event.side), open: undefined };
        case "sorted": {
            const now = screen.sort[event.side];
            return { ...screen, sort: { ...screen.sort, [event.side]: { header: event.header, isDown: now.header === event.header && !now.isDown } } };
        }
        case "folded": {
            const folded = new Set(screen.folded);
            if (!folded.delete(event.key)) folded.add(event.key);
            return { ...screen, folded };
        }
        case "foldedAll":
            return { ...screen, folded: new Set(screen.folded.size ? [] : event.keys) };
        case "moved":
            return { ...screen, active: { ...screen.active, [event.side]: event.to } };
        case "grown":
            return grow(screen, event);
        case "reached": {
            const { side, at, fromTop } = event;
            const start = fromTop ? 0 : Math.max(0, at - PAGE / 2);
            return { ...screen, first: { ...screen.first, [side]: start }, limit: { ...screen.limit, [side]: Math.max(PAGE, at - start + PAGE / 2) } };
        }
        case "opened":
            return fit({ ...screen, open: event.open }, lists);
        case "closed":
            return screen.open ? { ...screen, open: undefined } : screen;
    }
}

/** The one row that the Tab key goes to: the last one that had the focus, or else the first of those that are drawn. */
export const stopOf = (drawn: readonly string[], active: string | undefined, first = drawn[0]): string | undefined => (active !== undefined && drawn.includes(active) ? active : drawn.includes(first) ? first : drawn[0]);
