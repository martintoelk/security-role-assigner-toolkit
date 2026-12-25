import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Finder, type Hit } from "./Finder";
import { Icon } from "./Icon";
import { arrows, Menu } from "./Menu";
import { capital, changesOf, countChanges, factOf, full, holders, listed, many, plural, rowOf, same, tally, toggle, wantedRow, withParts, type Change, type Fact, type Item, type Row, type Rows, type Rules, type Side } from "./rules";
import { dom, fit, isChoice, other, START, step, stopOf, type Filter, type Lists, type ScreenEvent } from "./screen";

// The screen of the Mirror design. Same file in every web tool: change it in the design, not here.
// What is picked, filtered, sorted and open is in screen.ts, what the ticks mean in rules.ts.

export interface Column {
    header: string;
    /** CSS width, such as "118px" or "25%". */
    width: string;
    value: (item: Item) => string | number;
    /** Left out in a small window. */
    isOptional?: boolean;
}

/** One kind of what is ticked, such as teams or users. The Role Manager has one tab with a tree in it. */
export interface Tab {
    id: string;
    label: string;
    one: string;
    items: readonly Item[];
    columns: readonly Column[];
    /** The filter beside the search, such as "All business units". Its values are the groups, in a tree the places. */
    filter?: string;
    /** What a group is, such as "Business unit". Then it is a column of the list to pick from too. In a tree it is groupName. */
    groupName?: string;
}

/** A filter that an item can be in several times, such as a solution. The tool keeps what is chosen, because it may have to read what is in it. */
export interface Scope {
    /** Tells it apart from the others of its side, such as "solution". */
    id: string;
    /** Without a choice, such as "All solutions". */
    label: string;
    options: readonly { id: string; name: string }[];
    value: string;
    onPick: (id: string) => void;
    has: (item: Item) => boolean;
}

/** What the sentence says about the picked rows. */
export interface Said {
    side: Side;
    picked: readonly Item[];
    facts: readonly Fact[];
    /** Only of what is picked. */
    changes: readonly Change[];
}

/** The verbs, each for one and for several that are picked: ["goes to", "go to"]. */
type Verb = readonly [string, string];
export interface Words {
    /** Before anything is picked: the headline and the line below it. */
    start: { title: string; text: string };
    plus: Record<Side, Verb>;
    less: Record<Side, Verb>;
    /** In the row: what happens to it. The side is the one that is picked. */
    row: Record<Side, { plus: string; less: string; moved?: string }>;
    /** The two groups of the list, by what is saved. The side is the one that is picked. */
    groups: Record<Side, (fact: Fact) => string>;
    /**
     * What a row has to do with the picked ones, such as the same business unit. Those come first, with that in the head of their
     * group, and "" is for all others. Undefined: no such groups.
     */
    near?: (item: Item, said: Pick<Said, "side" | "picked">) => string | undefined;
    /** Head of the group of the others: "other business units". */
    others?: string;
    /** Who loses something by these changes, such as "112 people can lose access". They are not on screen. */
    loss?: (changes: readonly Change[]) => string | undefined;
    /** Nothing changes yet: "Case Escalation is with 1 team". Gets the end of the sentence only. */
    idle: (said: Said) => string;
    /** The line below: who gains and who loses. loss is written in red, in front. */
    detail: (said: Said) => { loss?: string; text: string };
    /** Short: with numbers for names, because the headline has one line. Another headline than "[picked] [verb] [ticked]". */
    title?: (said: Said, isShort: boolean) => ReactNode | undefined;
    /** Another word in the row than row.plus and row.less. */
    rowWord?: (fact: Fact, said: Pick<Said, "side" | "picked">) => { text: string; isLoss?: boolean } | undefined;
    /** For a role that nobody has. */
    nobody: string;
    /** Head of the column that lists what else a row has, by the side that has the ticks. */
    also: Record<Side, string>;
    /** What a row of "who" says about itself while it is picked from. Without it: "3 roles". */
    holds?: (item: Item, row: Row) => string;
    /** Heads of the column with that, and with who has a role, in the lists to pick from. */
    counts: Record<Side, string>;
}

export interface MirrorProps {
    /** from: what the business unit beside the names is called in the head of its column. groupName: the same for the group, such as "Connector". */
    what: { label: string; one: string; items: readonly Item[]; from?: string; groupName?: string };
    tabs: readonly Tab[];
    saved: Rows;
    draft: Rows;
    onDraft: (draft: Rows) => void;
    rules: Rules;
    words: Words;
    /** Where a tick comes from, such as the business unit of a role. */
    parts?: { title: string; headers: Record<Side, string>; options: (who: Item, what: Item) => readonly { id: string; name: string }[]; nameOf: (part: string) => string };
    /** Makes the list a tree: place, group, item. The filters are the kinds of items, such as ["form", "Forms"]. */
    tree?: { kinds: readonly (readonly [one: string, label: string])[]; places: readonly { name: string; item?: Item }[]; groupName: string; states: Record<string, (item: Item, picked: readonly Item[]) => boolean> };
    /** More filters for each side, beside its search. One without options is left out. */
    scopes?: Partial<Record<Side, readonly Scope[]>>;
    /** Offers to give the picked rows the same as another one. */
    copyLabel?: string;
    /** Before anything is loaded, or after a switch: takes the place of both lists. */
    blank?: ReactNode;
    /** More buttons for what is picked, such as one that opens another tool. */
    actions?: (side: Side, picked: readonly Item[]) => ReactNode;
    /** Why the changes can't be reviewed yet. Stands below the headline. */
    problem?: string;
    onReview: () => void;
    /** A result or an error, below the sentence. */
    children?: ReactNode;
    /** What is picked from outside, such as by a tool that called this one. Another key picks again. */
    opening?: { side: Side; ids: readonly string[]; tab?: string; key: string };
}

const useNarrow = () => {
    const [isNarrow, setNarrow] = useState(() => innerWidth < 1180);
    useEffect(() => {
        const read = () => setNarrow(innerWidth < 1180);
        addEventListener("resize", read);
        return () => removeEventListener("resize", read);
    }, []);
    return isNarrow;
};
const NOTHING: readonly Item[] = [];
const NONE: Rows = new Map();
const NO_SCOPES: readonly Scope[] = [];
const isFilter = (kind?: string): kind is Filter => kind === "group" || kind === "state" || Boolean(kind?.startsWith("scope-"));
/** The values of the filter beside the search. */
const groupsOf = (items: readonly Item[]) => [...new Set(items.flatMap((item) => item.places ?? [item.group ?? ""]))].filter(Boolean).sort((left, right) => left.localeCompare(right));
/** A longer list of choices opens with a search. */
const MENU = 12;
/** Names of roles in a cell. The count stands in front, because the end of a long list is cut off. */
const FEW = 3;
/** Height of a row, for the empty part above when a list is drawn from further down. */
const ROW = 34;
// "2 roles" comes before "10 roles". Much faster than localeCompare, which counts with thousands of rows.
const { compare } = new Intl.Collator(undefined, { numeric: true });
const byText = (left: string | number, right: string | number) => (typeof left === "number" && typeof right === "number" ? left - right : compare(String(left), String(right)));
const byName = (left: Item, right: Item) => compare(left.name, right.name) || compare(left.from ?? "", right.from ?? "") || compare(left.group ?? "", right.group ?? "");
const byFirst = (left: Item, right: Item) => Number(right.isFirst ?? false) - Number(left.isFirst ?? false);

/** The words of a search. All of them have to be somewhere in the row. */
const wordsIn = (text: string) => text.toLocaleLowerCase().split(/\s+/).filter(Boolean);
/** "14 roles: Account Auditor, Basic User, ...", with those that are searched for in front. */
function counted(items: readonly Item[], one: string, search: string, nameOf: (item: Item) => string = full): string {
    const query = wordsIn(search);
    const isHit = (item: Item) => query.some((word) => item.name.toLocaleLowerCase().includes(word));
    const names = (query.length ? [...items].sort((left, right) => Number(isHit(right)) - Number(isHit(left))) : items).map(nameOf);
    return `${names.length > FEW ? `${plural(names.length, one)}: ` : ""}${names.slice(0, 40).join(", ")}${names.length > 40 ? ", ..." : ""}`;
}
/** Shows where the search was found. */
function Marked({ text, search }: { text: string; search: string }) {
    const query = wordsIn(search).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!query.length) return <>{text}</>;
    return <>{text.split(new RegExp(`(${query.join("|")})`, "i")).map((piece, index) => (index % 2 ? <mark key={index}>{piece}</mark> : piece))}</>;
}

export function Mirror(props: MirrorProps) {
    const { what, tabs, saved, draft, onDraft, rules, words, parts, tree, scopes, copyLabel, blank, actions, problem, onReview, children, opening } = props;
    const base = useId();
    const [kept, setScreen] = useState(START);
    const [spoken, setSpoken] = useState("");
    const isNarrow = useNarrow();
    const focusNext = useRef<string>();
    /** How many rows each side would have if all were drawn. */
    /** All rows of a list as they are on the page, drawn or not. */
    const rowIds = useRef<Record<Side, readonly string[]>>({ what: [], who: [] });
    const panes = useRef<HTMLDivElement>(null);
    const headline = useRef<HTMLHeadingElement>(null);

    const allWho = useMemo(() => tabs.flatMap((one) => one.items), [tabs]);
    const isBlank = Boolean(blank);
    const scopesOf = (of: Side) => scopes?.[of]?.filter((scope) => scope.options.length) ?? NO_SCOPES;
    const filterOf = (of: Side, scope: Scope): Filter => `scope-${of}-${scope.id}`;
    const scopeIds = (["what", "who"] as const).flatMap((of) => scopesOf(of).map((scope) => filterOf(of, scope)));
    const lists = useMemo((): Lists => {
        const isApart = rules.isApart ?? rules.isSwap;
        const byId = isApart && new Map(what.items.map((item) => [item.id, item]));
        return {
            isBlank,
            what: what.items.map((item) => item.id),
            tabs: tabs.map(({ id, items }) => ({ id, items: items.map((item) => item.id), groups: groupsOf(items) })),
            kinds: tree ? tree.kinds.map(([one]) => one) : [],
            states: tree ? Object.keys(tree.states) : [],
            scopes: scopeIds,
            canCopy: Boolean(copyLabel),
            hasChanges: draft.size > 0,
            hasParts: (id, side, ids) => Boolean(parts) && ids.some((one) => (side === "what" ? wantedRow(saved, draft, id).has(one) : wantedRow(saved, draft, one).has(id))),
            isApart: byId && ((left, right) => isApart!(byId.get(left)!, byId.get(right)!)),
        };
        // Of the others only counts whether they are there, or what is in them.
    }, [isBlank, what.items, tabs, rules, tree?.kinds, tree && Object.keys(tree.states).join(), scopeIds.join("\n"), copyLabel, Boolean(parts), saved, draft]);
    const screen = useMemo(() => fit(kept, lists), [kept, lists]);
    const send = (event: ScreenEvent) => setScreen((now) => step(now, event, lists));
    const { side: lead, picked: pickedIds, find, group, kind, state, folded, sort, limit, first, active, open } = screen;
    const menu = open?.type === "menu" ? open : undefined;
    const finder = open?.type === "finder" ? open.kind : undefined;
    const tab = tabs.find((one) => one.id === screen.tab) ?? tabs[0];
    // What was open over the old lists doesn't come back with the new ones.
    useLayoutEffect(() => {
        if (isBlank) send({ type: "closed" });
    }, [isBlank]);

    const picked = useMemo(() => {
        const ids = new Set(pickedIds);
        return lead ? (lead === "what" ? what.items : tab.items).filter((item) => ids.has(item.id)) : NOTHING;
    }, [lead, pickedIds, what.items, tab]);
    const have = useMemo(() => holders(saved, draft, allWho), [saved, draft, allWho]);
    const had = useMemo(() => holders(saved, NONE, allWho), [saved, allWho]);
    const changes = useMemo(() => changesOf(saved, draft, allWho), [saved, draft, allWho]);
    const total = useMemo(() => countChanges(rules, changes), [rules, changes]);
    const changed = useMemo(() => ({ what: new Set(changes.map((change) => change.whatId)), who: new Set(changes.map((change) => change.who.id)) }), [changes]);

    const source = (of: Side) => (of === "what" ? what.items : tab.items);
    /** The scopes where something is chosen. What is no longer offered could not be seen or taken back. */
    const isSet = (scope: Scope) => scope.options.some((option) => option.id === scope.value);
    const setScopes = (of: Side) => scopesOf(of).filter(isSet);
    const byId = useMemo(() => new Map(what.items.map((item, index) => [item.id, { item, index }])), [what.items]);
    /** In the order of the list. Goes by the row, because the list can hold thousands. */
    const whatIn = (row: Row) => [...row.keys()].flatMap((id) => byId.get(id) ?? []).sort((left, right) => left.index - right.index).map(({ item }) => item);
    /** Everything that a row shows, for the search. By what is saved, so that a tick never hides its own row. */
    const texts = useMemo(() => new Map<string, string>(), [what.items, tab, saved]);
    const textOf = (of: Side, item: Item) => {
        let text = texts.get(dom(of, item.id));
        if (text === undefined) {
            const cells = of === "who" ? [...tab.columns.map((column) => column.value(item)).filter((value) => typeof value === "string"), ...whatIn(rowOf(saved, item.id)).map(full)] : [];
            text = [item.name, item.from, item.group, item.mark, item.hint, ...(item.places ?? []), ...cells].join("\n").toLocaleLowerCase();
            texts.set(dom(of, item.id), text);
        }
        return text;
    };
    const shown = useMemo(() => {
        const placeNames = tree && new Set(tree.places.map((place) => place.name));
        const seen = (of: Side) => {
            const query = wordsIn(find[of]);
            const set = setScopes(of);
            return source(of).filter((item) => {
                if (query.length) {
                    const text = textOf(of, item);
                    if (!query.every((word) => text.includes(word))) return false;
                }
                if (!set.every((scope) => scope.has(item))) return false;
                if (of === "what") return true;
                // What has no place in the tree can't be ticked by "all shown" either.
                if (placeNames && !item.places?.some((place) => placeNames.has(place))) return false;
                if (group && !(item.places ?? [item.group]).includes(group)) return false;
                return (!kind || item.one === kind) && (!state || !tree || tree.states[state](item, picked));
            });
        };
        const list = { what: seen("what"), who: seen("who") };
        // The lists to pick from. The other one is sorted with its ticks. All go by what is saved, so that a tick moves no row.
        for (const of of ["what", "who"] as const) {
            if (!isChoice(of, lead)) continue;
            const columns = choiceColumns(of);
            const by = columns.find((column) => column.header === sort[of].header) ?? columns[0];
            const values = new Map(list[of].map((item) => [item, by.by?.(item) ?? by.value(item, true)]));
            const turn = sort[of].isDown ? -1 : 1;
            list[of].sort((left, right) => byFirst(left, right) || byText(values.get(left)!, values.get(right)!) * turn || byName(left, right));
        }
        return list;
        // choiceColumns only depends on these.
    }, [what.items, tab, find, group, kind, state, lead, picked, tree, scopes, texts, sort, had, words]);
    const isFiltered = (of: Side) => Boolean(find[of].trim() || setScopes(of).length || (of === "who" && (group || kind || state)));

    const say = (text: string) => setSpoken((now) => (now === text ? `${text}\u00a0` : text));

    /** Where the keyboard is. A row or button can go away under it, and then the next key would go nowhere. */
    const focused = useRef<HTMLElement>();
    /** The row that was just asked to be drawn. Asked only once, or a row that never comes would ask without end. */
    const awaited = useRef<string>();
    const isLost = () => document.activeElement === document.body || !document.activeElement;
    useLayoutEffect(() => {
        // A sorted row can be drawn anew. Then it is another element with the same id.
        const id = focusNext.current ?? (isLost() && focused.current?.isConnected === false ? focused.current.id : undefined);
        focusNext.current = undefined;
        if (id === undefined) return;
        const of = id.startsWith("who-") ? "who" : "what";
        const at = document.getElementById(id) ? -1 : rowIds.current[of].indexOf(id);
        const isAsked = awaited.current === id;
        awaited.current = undefined;
        if (at >= 0 && !isAsked) {
            focusNext.current = awaited.current = id;
            return send({ type: "reached", side: of, at, fromTop: !isChoice(of, lead) || Boolean(tree && of === "who") });
        }
        // The button of a menu goes with its tick. Then the tick itself is next.
        const next = document.getElementById(id) ?? document.getElementById(id.replace(/^u-/, "")) ?? panes.current?.querySelector<HTMLElement>(`#${lead ? other(lead) : "what"}-rows [tabindex="0"]`) ?? headline.current;
        next?.focus({ preventScroll: true });
        next?.scrollIntoView?.({ block: "nearest" });
    });
    // A search gives the focus back to where it was. That can have been nowhere.
    const wasOpen = useRef(false);
    useLayoutEffect(() => {
        if (wasOpen.current && !open && isLost()) headline.current?.focus({ preventScroll: true });
        wasOpen.current = Boolean(open);
    }, [open]);

    /* ---- picking ---- */
    // Another question or another tab starts at the top.
    useLayoutEffect(() => {
        if (lead) panes.current?.querySelector(`#${other(lead)}-rows`)?.scrollTo?.(0, 0);
    }, [lead]);
    useLayoutEffect(() => {
        if (lead !== "who") panes.current?.querySelector("#who-rows")?.scrollTo?.(0, 0);
    }, [tab.id]);
    const restart = () => {
        const id = lead === "what" ? dom("what", picked[0].id) : active.what;
        send({ type: "restarted" });
        focusNext.current = shown.what.length ? stopOf(shown.what.map((item) => dom("what", item.id)), id) : "what-find";
    };
    const show = (of: Side, item: Item, tabOf?: string) => {
        // Nothing may hide the row that was asked for.
        for (const scope of setScopes(of)) if (!scope.has(item)) scope.onPick("");
        send({ type: "asked", side: of, ids: [item.id], tab: tabOf });
        focusNext.current = dom(of, item.id);
    };
    const pickRow = (of: Side, item: Item, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, from?: string) => {
        send({ type: "picked", side: of, id: item.id, from, how: event.shiftKey ? "range" : event.ctrlKey || event.metaKey ? "more" : "one", shown: shown[of].map((row) => row.id) });
        focusNext.current = dom(of, item.id);
    };

    useEffect(() => {
        if (!opening) return;
        const items = (opening.side === "what" ? what.items : allWho).filter((item) => opening.ids.includes(item.id));
        if (!items.length) return;
        send({ type: "asked", side: opening.side, ids: items.map((item) => item.id), tab: opening.tab });
        focusNext.current = dom(opening.side, items[0].id);
    }, [opening?.key]);

    /* ---- the side with the ticks ---- */
    const factFor = (item: Item) => factOf(saved, draft, picked, lead!, item);
    const facts = useMemo(() => {
        if (!lead) return [];
        const { isSwap } = rules;
        const hasSwap = (who: Item, wanted: Item) => what.items.some((item) => isSwap!(item, wanted) && rowOf(saved, who.id).has(item.id));
        const fitting = isSwap ? shown[other(lead)].filter((item) => picked.some((one) => (lead === "what" ? hasSwap(item, one) : hasSwap(one, item)))) : shown[other(lead)];
        const list = fitting.map(factFor);
        if (lead === "what" && tree) return list;
        const own = columnsOf(other(lead));
        const { header, isDown } = sort[other(lead)];
        const value = (own.find((column) => column.header === header) ?? own[0]).sortBy;
        const query = wordsIn(find[other(lead)]);
        const isNamed = (fact: Fact) => query.every((word) => fact.item.name.toLocaleLowerCase().includes(word));
        const values = new Map(list.map((fact) => [fact, value(fact)]));
        return list.sort((left, right) => byFirst(left.item, right.item) || (query.length ? Number(isNamed(right)) - Number(isNamed(left)) : 0) || byText(values.get(left)!, values.get(right)!) * (isDown ? -1 : 1) || byName(left.item, right.item));
        // columnsOf only depends on these.
    }, [saved, draft, picked, lead, shown, sort, isNarrow, tab, rules, words]);

    // Rows are sorted by what is saved, so that a tick never moves its own row. The cells say what will be.
    function alsoOf(fact: Fact, isSaved = false): string {
        const ids = new Set(pickedIds);
        if (lead === "what") {
            // What it has now of those that take each other's place.
            if (rules.isSwap) return what.items.filter((item) => rowOf(saved, fact.item.id).has(item.id) && picked.some((one) => rules.isSwap!(item, one))).map((item) => item.name).join(", ");
            const row = wantedRow(saved, isSaved ? NONE : draft, fact.item.id);
            // What everybody has says nothing, so the rare ones go first. The business unit only where it is another one.
            const rare = whatIn(row).filter((item) => tree || !ids.has(item.id)).sort((left, right) => (had.get(left.id)?.length ?? 0) - (had.get(right.id)?.length ?? 0));
            return counted(rare, what.one, find.who, (item) => (item.from === fact.item.group ? item.name : full(item)));
        }
        return counted(((isSaved ? had : have).get(fact.item.id) ?? []).filter((item) => !ids.has(item.id) && (tree || item.one === tab.one)), tab.one, find.what);
    }

    interface Choice {
        header: string;
        width: string;
        /** As it will be, or as it is saved. */
        value: (item: Item, isSaved?: boolean) => string;
        /** What it is sorted by, if that is not the text. */
        by?: (item: Item) => number;
    }
    interface Drawn {
        header: string;
        width?: string;
        className?: string;
        sortBy: (fact: Fact) => string | number;
        text?: (fact: Fact) => string;
        isParts?: boolean;
    }
    function columnsOf(of: Side): Drawn[] {
        const name: Drawn = { header: tree && of === "who" ? "Name" : capital(of === "who" ? tab.one : what.one), sortBy: (fact) => fact.item.name };
        const also: Drawn[] = isNarrow || !words.also[of] ? [] : [{ header: words.also[of], width: of === "who" ? "22%" : "27%", className: "also", sortBy: (fact) => alsoOf(fact, true), text: (fact) => alsoOf(fact) }];
        const from: Drawn[] = parts ? [{ header: parts.headers[of], width: of === "who" ? "172px" : "200px", isParts: true, sortBy: (fact) => partText(fact.before) }] : [];
        const unit: Drawn[] = of === "what" && what.from ? [{ header: what.from, width: "170px", sortBy: (fact) => fact.item.from ?? "", text: (fact) => fact.item.from ?? "" }] : [];
        const own: Drawn[] =
            of === "who"
                ? tab.columns.filter((column) => !(isNarrow && column.isOptional)).map((column) => ({ header: column.header, width: column.width, sortBy: (fact) => column.value(fact.item), text: (fact) => { const value = column.value(fact.item); return typeof value === "number" ? value.toLocaleString() : value; }, className: tab.items.length && typeof column.value(tab.items[0]) === "number" ? "num" : undefined }))
                : tree
                  ? []
                  : [{ header: tab.label, width: "88px", className: "num", sortBy: (fact) => countIn(had, fact.item), text: (fact) => countIn(have, fact.item).toLocaleString() }];
        // In the tree the kind of a row says more than anything else.
        return tree && of === "who" ? [name, ...own.slice(0, 1), ...also, ...own.slice(1)] : [name, ...unit, ...also, ...own, ...from];
    }
    /** Those of the list to pick from. A function, because the rows are sorted by them further up. */
    function choiceColumns(of: Side): Choice[] {
        const groupName = of === "who" ? (tree?.groupName ?? tab.groupName) : what.groupName;
        const holds = (item: Item, isSaved = false) => {
            const rows = isSaved ? NONE : draft;
            if (of === "who") return words.holds?.(item, wantedRow(saved, rows, item.id)) ?? plural(wantedRow(saved, rows, item.id).size, what.one);
            return tally((isSaved ? had : have).get(item.id) ?? [], { countsOnly: true }).replace(" and ", ", ") || words.nobody;
        };
        return [
            { header: tree && of === "who" ? "Name" : capital(of === "who" ? tab.one : what.one), width: "minmax(0, 1fr)", value: (item) => item.name },
            ...(groupName ? [{ header: groupName, width: "minmax(0, 32%)", value: (item: Item) => item.group ?? "" }] : []),
            of === "what" && what.from ? { header: what.from, width: "minmax(0, 42%)", value: (item) => item.from ?? "" } : { header: words.counts[of], width: groupName ? "minmax(0, 27%)" : "minmax(0, 42%)", value: holds, by: of === "what" ? (item) => had.get(item.id)?.length ?? 0 : words.holds ? undefined : (item) => rowOf(saved, item.id).size },
        ];
    }
    // A function too.
    function countIn(all: ReadonlyMap<string, Item[]>, item: Item) {
        return (all.get(item.id) ?? []).filter((one) => one.one === tab.one).length;
    }
    function partText(from: Fact["wanted"]): string {
        const all = from.filter((one) => one !== undefined);
        if (!parts || !all.length) return "";
        const texts = new Set(all.map((one) => (one.length > 2 ? `${one.length} units` : listed(one.map(parts.nameOf)))));
        return texts.size > 1 ? "Different" : [...texts][0];
    }

    const change = (fact: Fact) => {
        if (!lead) return;
        const next = toggle(rules, saved, draft, picked, lead, fact);
        onDraft(next);
        const now = factOf(saved, next, picked, lead, fact.item);
        const count = countChanges(rules, changesOf(saved, next, allWho));
        say(`${full(fact.item)}: ${wordOf(now).text || (now.on ? "ticked, no change" : "not ticked, no change")}. ${plural(count, "change")} to review.`);
    };
    const changeAll = (list: readonly Fact[]) => {
        const isFull = list.every((fact) => fact.on === picked.length);
        const next = list.reduce((rows, fact) => toggle(rules, saved, rows, picked, lead!, factOf(saved, rows, picked, lead!, fact.item), !isFull), draft);
        onDraft(next);
        say(`${plural(countChanges(rules, changesOf(saved, next, allWho)), "change")} to review.`);
    };

    /* ---- words ---- */
    function wordOf(fact: Fact): { text: string; isLoss?: boolean } {
        const special = words.rowWord?.(fact, { side: lead!, picked });
        if (special) return special;
        const own = words.row[lead!];
        const of = (text: string, count: number) => (picked.length > 1 ? `${text}: ${count} of ${picked.length}` : text);
        if (fact.plus) return { text: of(own.plus, fact.plus) };
        if (fact.less) return { text: of(own.less, fact.less) };
        if (fact.isMoved) return { text: own.moved ?? "" };
        if (fact.on && fact.on < picked.length) return { text: `${fact.on} of ${picked.length}` };
        return { text: fact.item.mark ?? fact.item.hint ?? "", isLoss: Boolean(fact.item.mark) };
    }

    const said = useMemo((): Said | undefined => {
        if (!lead) return undefined;
        const ids = new Set(pickedIds);
        const list = lead === "what" ? allWho : what.items;
        return { side: lead, picked, facts: list.map((item) => factOf(saved, draft, picked, lead, item)), changes: changes.filter((one) => ids.has(lead === "what" ? one.whatId : one.who.id)) };
    }, [lead, picked, saved, draft, changes, allWho, what.items]);

    /**
     * The headline is always equally high, so that no tick moves the lists. What does not fit says numbers for names. If that is still
     * too long, it has two small lines from then on, until something else is picked.
     */
    const sentenceOf = (isShort: boolean): ReactNode => {
        if (!said || !lead) return words.start.title;
        const special = words.title?.(said, isShort);
        if (special) return special;
        const one = picked[0].one;
        const [plus, less] = [said.facts.filter((fact) => fact.plus), said.facts.filter((fact) => fact.less)];
        const moved = said.facts.filter((fact) => fact.isMoved && !fact.plus && !fact.less);
        const touched = picked.filter((_, index) => said.facts.some((fact) => Boolean(fact.wanted[index]) !== Boolean(fact.before[index]))).length;
        const isPart = picked.length > 1 && touched > 0 && touched < picked.length;
        const isUneven = picked.length > 1 && plus.length > 0 && less.length > 0 && picked.some((_, index) => plus.some((fact) => fact.wanted[index] && !fact.before[index]) !== less.some((fact) => fact.before[index] && !fact.wanted[index]));
        const subject = picked.length === 1 ? <span>{full(picked[0])}</span> : isPart && !isUneven ? `${touched} of ${plural(picked.length, one)}` : plural(picked.length, one);
        const sum = (list: Fact[], key: "plus" | "less") => list.reduce((all, fact) => all + fact[key], 0);
        if (isUneven)
            return (
                <>
                    {subject}
                    <span>
                        : <ins>{sum(plus, "plus")} added</ins>, <del>{sum(less, "less")} removed</del>
                    </span>
                </>
            );
        const verb = picked.length > 1 && !(isPart && touched === 1) ? 1 : 0;
        const names = (list: Fact[], isMore: boolean) => tally(list.map((fact) => fact.item), { countsOnly: isShort, more: isMore && lead === "what" && said.facts.some((fact) => fact.was) ? "more " : "" });
        const phrases: ReactNode[] = [];
        if (plus.length) phrases.push(<>{words.plus[lead][verb]} <ins>{names(plus, true)}</ins></>);
        if (less.length && words.less[lead][verb]) phrases.push(<>{words.less[lead][verb]} <del>{names(less, false)}</del></>);
        if (moved.length) phrases.push(<>{verb ? "change" : "changes"} the business unit for <ins>{names(moved, false)}</ins></>);
        if (!phrases.length) return <>{subject}<span> {words.idle(said)}</span></>;
        return (
            <>
                {subject}
                <span> </span>
                {phrases.map((phrase, index) => (
                    <span key={index}>
                        {index > 0 && (index === phrases.length - 1 ? " and " : ", ")}
                        {phrase}
                    </span>
                ))}
            </>
        );
    };
    const sentence = useMemo(() => ({ long: sentenceOf(false), short: sentenceOf(true) }), [said, words]);
    const [width, setWidth] = useState(0);
    // Also the text itself: its font can arrive late, and somebody can have set wider spacing.
    const [, setTextWidth] = useState(0);
    useEffect(() => {
        const line = headline.current;
        if (!line || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver((entries) => {
            for (const { target, contentRect } of entries) (target === line ? setWidth : setTextWidth)(Math.round(contentRect.width));
        });
        observer.observe(line);
        observer.observe(line.firstElementChild!);
        return () => observer.disconnect();
    }, [isBlank]);
    // Tried from the longest on, before anything is painted: 0 all names, 1 numbers, 2 two lines.
    const subject = `${lead ?? ""} ${pickedIds.join()} ${width}`;
    // By what the sentence is made of, not by the sentence: while an update of the screen waits, React works out the later ones again
    // each time it draws. Then the sentence is a new object every time, and this would never end.
    const madeOf = [saved, draft, words, what.items, allWho];
    const [fitted, setFitted] = useState<{ madeOf: readonly unknown[]; subject?: string; level: number }>({ madeOf: [], level: 0 });
    const level = fitted.subject === subject && (fitted.level === 2 || madeOf.every((one, index) => one === fitted.madeOf[index])) ? fitted.level : 0;
    useLayoutEffect(() => {
        const line = headline.current;
        if (line && level < 2 && line.scrollWidth > line.clientWidth + 1) setFitted({ madeOf, subject, level: level + 1 });
    });
    const detail = said ? words.detail(said) : { text: words.start.text };
    // Where a whole row counts as one change, the rest of it is none that waits.
    const waiting = useMemo(() => {
        if (!said) return changes;
        const own = new Set(said.changes);
        const rows = new Set(rules.count && said.changes.map((change) => change.who));
        return changes.filter((change) => !own.has(change) && !rows.has(change.who));
    }, [changes, said, rules]);
    const elsewhere = countChanges(rules, waiting);
    const elsewhereLoss = waiting.length ? words.loss?.(waiting) : undefined;
    const isReady = total > 0 && !problem;

    // The picked rows and their sentence, once they are on screen.
    const heard = useRef<string>();
    useEffect(() => {
        const now = `${lead ?? ""}${pickedIds.join()}`;
        if (heard.current !== undefined && heard.current !== now && lead) say(`${headline.current?.textContent}. ${facts.length.toLocaleString()} to tick below.`);
        heard.current = now;
    }, [lead, pickedIds, facts.length]);

    /* ---- drawing ---- */
    /** What is drawn of the rows. */
    const cut = <T,>(of: Side, rows: readonly T[], idOf: (row: T) => string) => {
        rowIds.current[of] = rows.map(idOf);
        return rows.slice(first[of], first[of] + limit[of]);
    };
    const seg = (options: readonly (readonly [string, string])[], value: string, onPick: (id: string) => void, prefix: string) => (
        <div className="seg" role="radiogroup" aria-label="Show" onKeyDown={arrows}>
            {options.map(([id, label]) => (
                <button key={id} type="button" role="radio" id={`${prefix}${id || "all"}`} aria-checked={id === value} tabIndex={id === value ? 0 : -1} onClick={() => onPick(id)}>
                    {label}
                </button>
            ))}
        </div>
    );
    /** What a filter offers. The first one is everything. */
    const choices = (filter: Filter): { value: string; options: { id: string; name: string }[]; onPick: (id: string) => void } => {
        if (filter === "group") return { value: group, options: [{ id: "", name: tab.filter ?? "All" }, ...groupsOf(tab.items).map((name) => ({ id: name, name }))], onPick: (value) => send({ type: "filtered", by: "group", value }) };
        if (filter === "state") return { value: state, options: [{ id: "", name: "Any state" }, ...Object.keys(tree?.states ?? {}).map((name) => ({ id: name, name }))], onPick: (value) => send({ type: "filtered", by: "state", value }) };
        const scope = (["what", "who"] as const).flatMap((of) => scopesOf(of).filter((one) => filterOf(of, one) === filter))[0];
        const { label, options, onPick } = scope;
        return {
            value: isSet(scope) ? scope.value : "",
            options: [{ id: "", name: label }, ...options],
            onPick: (value) => {
                onPick(value);
                send({ type: "filtered", value });
            },
        };
    };
    const drop = (filter: Filter) => {
        const { value, options } = choices(filter);
        const isLong = options.length > MENU;
        const label = options.find((option) => option.id === value)?.name ?? options[0].name;
        return (
            <button key={filter} type="button" className={`unitpick${value ? " set" : ""}`} id={`pick-${filter}`} aria-haspopup={isLong ? "dialog" : "menu"} aria-expanded={isLong ? undefined : menu?.kind === filter} aria-label={`Filter: ${label}`} onClick={() => send(menu?.kind === filter ? { type: "closed" } : { type: "opened", open: isLong ? { type: "finder", kind: filter } : { type: "menu", from: `pick-${filter}`, kind: filter } })}>
                <span>{label}</span>
                <Icon name="caret-down" />
            </button>
        );
    };

    const pane = (of: Side) => {
        // At first the roles are the sheet to start on, and the other list is there too.
        const role = (lead ? lead === of : of === "who") ? "lead" : "answer";
        const one = of === "what" ? what.one : tab.one;
        const title = label(of);
        return (
            <section className={`pane ${role}`} id={of} key={of}>
                <div className="head">
                    {of === "what" ? (
                        <h3 id="what-title">{title}</h3>
                    ) : (
                        <>
                            {tree
                                ? seg([["", "All"], ...tree.kinds], kind, (value) => send({ type: "filtered", by: "kind", value }), "type-")
                                : seg(tabs.map((each) => [each.id, each.label] as const), tab.id, (id) => send({ type: "switched", tab: id }), "tab-")}
                            <h3 className="sr-only" id="who-title">
                                {title}
                            </h3>
                        </>
                    )}
                </div>
                <div className="tools">
                    <label className="find">
                        <Icon name="magnifying-glass" />
                        <span className="sr-only">Search {title.toLowerCase()}</span>
                        <input
                            id={`${of}-find`}
                            type="search"
                            autoComplete="off"
                            placeholder={of === "who" && tree ? "Search names, tables, roles" : `Search ${plural(source(of).length, one)}${of === "what" && what.from ? ` or ${many(what.from.toLowerCase())}` : ""}`}
                            value={find[of]}
                            onChange={(event) => send({ type: "searched", side: of, text: event.target.value })}
                        />
                    </label>
                    {scopesOf(of).map((scope) => drop(filterOf(of, scope)))}
                    {of === "who" && tab.filter && drop("group")}
                    {of === "who" && tree && lead === "what" && drop("state")}
                </div>
                <div className="rows" id={`${of}-rows`} onScroll={grow(of)}>
                    {!isChoice(of, lead) ? (
                        of === "who" && tree ? drawTree() : drawTable(of)
                    ) : (
                        drawChoices(of)
                    )}
                </div>
                <p className="tip" id={`${of}-tip`}>
                    {isChoice(of, lead) ? (
                        "Ctrl or Shift selects several"
                    ) : hiddenOn ? (
                        <>
                            {hiddenOn.toLocaleString()} more with a tick {hiddenOn === 1 ? "is" : "are"} hidden by the filters. {clearButton(of, "Show all", "show")}
                        </>
                    ) : (
                        `Space ticks. The arrow or Enter ${of === "who" ? `shows all ${many(what.one)} of that` : "goes to that"} ${one}.`
                    )}
                </p>
            </section>
        );
    };

    const grow = (of: Side) => (event: { currentTarget: HTMLElement }) => {
        const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
        const total = rowIds.current[of].length;
        if (scrollTop + 2 * clientHeight > scrollHeight) send({ type: "grown", side: of, total });
        // Far into the empty part above, the rows of that place are drawn. Close to it, some more.
        const above = first[of] * ROW;
        if (scrollTop + clientHeight < above) {
            const at = Math.floor((scrollTop + clientHeight / 2) / ROW);
            // The keyboard goes along, because the row that had it is no longer drawn.
            if (event.currentTarget.contains(document.activeElement)) {
                focusNext.current = rowIds.current[of][at];
                send({ type: "moved", side: of, to: focusNext.current });
            }
            send({ type: "reached", side: of, at });
        } else if (scrollTop - 2 * clientHeight < above) send({ type: "grown", side: of, total, isUp: true });
    };

    const clearButton = (of: Side, text: string, id: "show" | "clear") => (
        <button
            type="button"
            className="link"
            id={`${id}-${of}`}
            onClick={() => {
                send({ type: "cleared", side: of });
                for (const scope of setScopes(of)) scope.onPick("");
                focusNext.current = `${of}-find`;
            }}
        >
            {text}
        </button>
    );
    /** Ticks that the filters hide. Without them the list would look as if there were no more. */
    const hiddenOn = (() => {
        if (!said || !lead || !isFiltered(other(lead))) return 0;
        const seen = new Set(shown[other(lead)]);
        const list = new Set(source(other(lead)));
        return said.facts.filter((fact) => (fact.on || fact.less) && list.has(fact.item) && !seen.has(fact.item)).length;
    })();
    const nothing = (of: Side) => {
        rowIds.current[of] = [];
        return (
            <p className="none">
                {source(of).length ? "Nothing matches. " : "There are none. "}
                {isFiltered(of) && clearButton(of, "Clear filters", "clear")}
            </p>
        );
    };

    function drawChoices(of: Side) {
        const list = shown[of];
        if (!list.length) return nothing(of);
        const drawn = cut(of, list, (item) => dom(of, item.id));
        const stop = stopOf(drawn.map((item) => dom(of, item.id)), active[of], dom(of, (list.find((item) => picked.includes(item)) ?? list[0]).id));
        const [, ...columns] = choiceColumns(of);
        return (
            <div className="choices" style={{ "--columns": choiceColumns(of).map((column) => column.width).join(" ") } as CSSProperties}>
                <div className="heads" role="group" aria-label={`Sort ${label(of).toLowerCase()}`}>
                    {choiceColumns(of).map((column, index) => sorter(of, column.header, index, sortedOf(of, choiceColumns(of)) === index))}
                </div>
                <div role="listbox" aria-multiselectable="true" aria-labelledby={`${of}-title`} id={`${of}-list`} style={{ paddingTop: first[of] * ROW }}>
                    {drawn.map((item, index) => (
                        <div key={item.id} className={`opt${index && item.from && drawn[index - 1].name === item.name ? " same" : ""}`} role="option" id={dom(of, item.id)} aria-selected={picked.includes(item)} aria-posinset={first[of] + index + 1} aria-setsize={list.length} tabIndex={dom(of, item.id) === stop ? 0 : -1}>
                            <span>
                                <Marked text={item.name} search={find[of]} />
                                {(item.mark ?? item.hint) && <small className={item.mark ? "bad" : undefined}> {item.mark ?? item.hint}</small>}
                                {changed[of].has(item.id) && (
                                    <>
                                        <i />
                                        <span className="sr-only">, has changes</span>
                                    </>
                                )}
                            </span>
                            {columns.map((column) => (
                                <small key={column.header} className={column.header === what.from ? "unit" : undefined}>
                                    <span className="sr-only">, </span>
                                    <Marked text={column.value(item)} search={find[of]} />
                                </small>
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    const label = (of: Side) => (of === "what" ? what.label : tab.label);
    /** Which column a list is sorted by. One that is gone from a smaller window counts as the name. */
    const sortedOf = (of: Side, columns: readonly { header: string }[]) => Math.max(0, columns.findIndex((column) => column.header === sort[of].header));
    const sorter = (of: Side, header: string, index: number, isSorted: boolean) => (
        <button key={header} type="button" className="sorter" id={`h-${of}-${index}`} data-sort={index ? header : ""} aria-label={isChoice(of, lead) ? `Sort by ${header.toLowerCase()}${isSorted ? `, sorted ${sort[of].isDown ? "descending" : "ascending"}` : ""}` : undefined}>
            <span>{header}</span>
            {isSorted && <Icon name={sort[of].isDown ? "caret-down" : "caret-up"} />}
        </button>
    );
    const tickCell = (fact: Fact, id: string, isStop: boolean) => {
        const word = wordOf(fact);
        return (
            <button type="button" className="tick" role="checkbox" id={id} aria-checked={fact.on === picked.length ? true : fact.on ? "mixed" : false} tabIndex={isStop ? 0 : -1}>
                <span className="box" aria-hidden="true">
                    <Icon name="check" className="y" />
                    <Icon name="minus" className="m" />
                </span>
                <span>
                    <b>
                        <Marked text={fact.item.name} search={find[other(lead!)]} />
                    </b>
                    {fact.item.from && <span className="sr-only">, {fact.item.from}</span>}{" "}
                    <em className={word.isLoss ? "bad" : undefined}>{word.text}</em>
                </span>
            </button>
        );
    };
    const cellOf = (column: Drawn, fact: Fact, id: string) => {
        if (column.isParts) {
            const text = partText(fact.wanted);
            return (
                <td role="gridcell" key={column.header}>
                    {fact.on > 0 && (
                        <button type="button" className="pop" id={`u-${id}`} tabIndex={-1} aria-haspopup="menu" aria-expanded={menu?.from === `u-${id}`} aria-label={`${fact.item.name}, ${column.header.toLowerCase()}: ${text}`}>
                            <span>{text}</span>
                            <Icon name="caret-up-down" />
                        </button>
                    )}
                </td>
            );
        }
        const text = column.text!(fact);
        return (
            <td role="gridcell" className={column.className} key={column.header} title={text.length > 24 ? text : undefined}>
                <Marked text={text} search={find[other(lead!)]} />
            </td>
        );
    };
    const turnCell = (of: Side, item: Item, id: string) => {
        const label = of === "who" ? `Show all ${many(what.one)} of ${item.name}` : `Go to ${full(item)}`;
        return (
            <td role="gridcell">
                <button type="button" className="turn" id={`t-${id}`} tabIndex={-1} aria-label={label} title={label}>
                    <Icon name={of === "who" ? "arrow-left" : "arrow-right"} />
                </button>
            </td>
        );
    };
    const tone = (fact: Fact) => (fact.plus || (fact.isMoved && !fact.less) ? "plus" : fact.less ? "less" : "");
    const heads = (of: Side, list: Drawn[], first?: ReactNode) => {
        const sorted = sortedOf(of, list);
        return (
            <thead>
                <tr role="row">
                    {list.map((column, index) => (
                        <th role="columnheader" scope="col" key={column.header} className={column.className} aria-sort={sorted === index ? (sort[of].isDown ? "descending" : "ascending") : "none"}>
                            {sorter(of, column.header, index, sorted === index)}
                            {index === 0 && first}
                        </th>
                    ))}
                    <th role="columnheader">
                        <span className="sr-only">Other way round</span>
                    </th>
                </tr>
            </thead>
        );
    };
    const widths = (list: Drawn[]) => (
        <colgroup>
            {list.map((column) => (
                <col key={column.header} style={{ width: column.width }} />
            ))}
            <col style={{ width: "44px" }} />
        </colgroup>
    );
    const bulk = (list: readonly Fact[], id: string) =>
        // Nobody wants the same role from every business unit.
        new Set(list.map((fact) => fact.item.name)).size < list.length && list.some((fact) => fact.item.from) ? undefined : (
        <button type="button" className="link" id={`bulk-${id}`} onClick={() => changeAll(list)}>
            {list.every((fact) => fact.on === picked.length) ? "Untick" : "Tick"} all {list.length.toLocaleString()} shown
        </button>
    );

    function drawTable(of: Side) {
        if (!facts.length) return nothing(of);
        const columns = columnsOf(of);
        const groups = new Map<string, Fact[]>();
        const near = new Map(facts.map((fact) => [fact, fact.was ? undefined : words.near?.(fact.item, { side: lead!, picked })]));
        for (const fact of [...facts].sort((left, right) => Number(right.was) - Number(left.was) || Number(Boolean(near.get(right))) - Number(Boolean(near.get(left))))) {
            const unit = near.get(fact);
            const title = words.groups[lead!](fact) + (unit === undefined ? "" : `, ${unit || words.others}`);
            const own = groups.get(title);
            if (own) own.push(fact);
            else groups.set(title, [fact]);
        }
        const stop = stopOf(cut(of, [...groups.values()].flat().map((fact) => dom(of, fact.item.id)), (id) => id), active[of]);
        let left = limit[of];
        return (
            <table role="grid" aria-labelledby={`${of}-title`} aria-rowcount={facts.length}>
                {widths(columns)}
                {heads(of, columns)}
                <tbody>
                    {[...groups].map(([title, list], index) => {
                        const drawn = list.slice(0, Math.max(0, left));
                        left -= drawn.length;
                        return [
                            <tr className="grp" role="row" key={title}>
                                <td role="gridcell" colSpan={columns.length + 1}>
                                    {title}
                                    <span>{list.length.toLocaleString()}</span>
                                    {isFiltered(of) && list.length > 1 && bulk(list, String(index))}
                                </td>
                            </tr>,
                            ...drawn.map((fact) => {
                                const id = dom(of, fact.item.id);
                                return (
                                    <tr className={`r ${tone(fact)}`} role="row" key={id} data-id={fact.item.id}>
                                        <td role="gridcell">{tickCell(fact, id, id === stop)}</td>
                                        {columns.slice(1).map((column) => cellOf(column, fact, id))}
                                        {turnCell(of, fact.item, id)}
                                    </tr>
                                );
                            }),
                        ];
                    })}
                </tbody>
            </table>
        );
    }

    function drawTree() {
        const columns = columnsOf("who");
        const sorted = sortedOf("who", columns);
        const turn = sort.who.isDown ? -1 : 1;
        const byColumn = (left: Fact, right: Fact) => (sorted || turn < 0 ? byText(columns[sorted].sortBy(left), columns[sorted].sortBy(right)) * turn : 0) || compare(left.item.one, right.item.one) || byName(left.item, right.item);
        const hits = new Map(facts.map((fact) => [fact.item.id, fact]));
        const isOpen = (key: string) => Boolean(find.who.trim()) || !folded.has(key);
        const rows: { id: string; element: (isStop: boolean) => ReactNode }[] = [];
        const fold = (key: string, name: string) => (
            <button type="button" className="fold" data-fold={key} tabIndex={-1} aria-label={`${isOpen(key) ? "Collapse" : "Expand"} ${name}`}>
                <Icon name="caret-down" />
            </button>
        );
        const plain = (id: string, level: number, key: string, name: string, note: string, cells: ReactNode) =>
            rows.push({
                id,
                element: (isStop) => (
                    <tr className={`r l${level} plain`} role="row" aria-level={level} aria-expanded={isOpen(key)} data-fold={key} key={id}>
                        <td role="gridcell" colSpan={cells ? undefined : columns.length + 1}>
                            <div className="cell">
                                {fold(key, name)}
                                <button type="button" className="tick name" id={id} tabIndex={isStop ? 0 : -1}>
                                    <b>{name}</b>
                                    <em>{note}</em>
                                </button>
                            </div>
                        </td>
                        {cells}
                    </tr>
                ),
            });
        const entry = (fact: Fact, id: string, level: number, before: ReactNode, key?: string) =>
            rows.push({
                id,
                element: (isStop) => (
                    <tr className={`r ${sorted ? "flat" : `l${level}`} ${tone(fact)}`} role="row" aria-level={level} aria-expanded={key ? isOpen(key) : undefined} data-id={fact.item.id} key={id}>
                        <td role="gridcell">
                            <div className="cell">
                                {before}
                                {tickCell(fact, id, isStop)}
                                {sorted > 0 && fact.item.group && fact.item.group !== "Dashboards" && <small className="table">{fact.item.group}</small>}
                            </div>
                        </td>
                        {columns.slice(1).map((column) => cellOf(column, fact, id))}
                        {turnCell("who", fact.item, id)}
                    </tr>
                ),
            });
        // By another column than the name it is one list, with everything in it once.
        if (sorted) for (const fact of [...facts].sort(byColumn)) if (!group || fact.item.places?.includes(group)) entry(fact, dom("who", fact.item.id), 1, null);
        const inside = new Map<string, Fact[]>();
        for (const fact of facts)
            for (const place of fact.item.places ?? []) {
                if (tree!.places.some((each) => each.name === place && each.item?.id === fact.item.id)) continue;
                const own = inside.get(place);
                if (own) own.push(fact);
                else inside.set(place, [fact]);
            }
        const places = tree!.places.map((place, index) => ({ ...place, index }));
        // The last ones can be a rest, such as "In no app". So they are turned around and not sorted.
        if (turn < 0) places.reverse();
        if (!sorted) places.forEach(({ name, item, index }) => {
            if (group && group !== name) return;
            const own = inside.get(name) ?? [];
            const top = item && hits.get(item.id);
            if (!own.length && !top) return;
            if (top) entry(top, `${dom("who", top.item.id)}_${index}`, 1, own.length ? fold(name, name) : <i className="fold" />, own.length ? name : undefined);
            else plain(`g-${index}`, 1, name, name, "", undefined);
            if (!own.length || !isOpen(name)) return;
            const groups = [...new Set(own.map((fact) => fact.item.group ?? ""))].sort((left, right) => Number(right === "Dashboards") - Number(left === "Dashboards") || compare(left, right) * turn);
            groups.forEach((title, at) => {
                const list = own.filter((fact) => (fact.item.group ?? "") === title).sort(byColumn);
                const key = `${name}/${title}`;
                const isTable = title !== "Dashboards";
                const also = isTable ? (list[0].item.places ?? []).filter((place) => place !== name) : [];
                plain(
                    `g-${index}-${at}`,
                    2,
                    key,
                    title,
                    also.length ? `also in ${listed(also)}` : "",
                    <>
                        {columns.length > 2 && <td role="gridcell">{isTable ? tree!.groupName : ""}</td>}
                        <td role="gridcell" colSpan={Math.max(2, columns.length - 1)}>
                            {tally(list.map((fact) => fact.item), { countsOnly: true })}
                        </td>
                    </>,
                );
                if (isOpen(key)) for (const fact of list) entry(fact, `${dom("who", fact.item.id)}_${index}`, 3, null);
            });
        });
        if (!rows.length) return nothing("who");
        const drawn = cut("who", rows, (row) => row.id);
        const stop = stopOf(drawn.map((row) => row.id), active.who);
        const keys = () => tab.items.flatMap((item) => (item.places ?? []).map((place) => `${place}/${item.group ?? ""}`));
        return (
            <table role="treegrid" aria-labelledby="who-title">
                {widths(columns)}
                {heads(
                    "who",
                    columns,
                    <>
                        {!sorted && !find.who.trim() && (
                            <button type="button" className="link" id="foldall" onClick={() => send({ type: "foldedAll", keys: keys() })}>
                                {folded.size ? "Expand all" : "Collapse all"}
                            </button>
                        )}
                        {isFiltered("who") && facts.length > 1 && bulk(facts, "0")}
                    </>,
                )}
                <tbody>{drawn.map((row) => row.element(row.id === stop))}</tbody>
            </table>
        );
    }

    /* ---- mouse and keyboard ---- */
    /** The lists have changed their width, so names wrap at other places. */
    const settled = (event: { target: EventTarget }) => event.target === panes.current && document.activeElement?.closest(".rows") && document.activeElement.scrollIntoView?.({ block: "nearest" });
    const paneOf = (target: EventTarget) => (target as Element).closest<HTMLElement>(".pane")?.id as Side | undefined;
    const itemOf = (of: Side, id?: string) => source(of).find((item) => item.id === id);
    const onClick = (event: MouseEvent) => {
        const target = event.target as Element;
        const of = paneOf(target);
        if (!of) return;
        const option = target.closest(".opt");
        if (option) {
            const item = itemOf(of, option.id.slice(of.length + 1));
            return item && pickRow(of, item, event);
        }
        const header = target.closest<HTMLElement>("[data-sort]")?.dataset.sort;
        if (header !== undefined) return send({ type: "sorted", side: of, header });
        const row = target.closest<HTMLElement>(".r");
        if (!row) return;
        const main = row.querySelector<HTMLElement>(".tick")!;
        const key = target.closest<HTMLElement>("[data-fold]")?.dataset.fold;
        if (key !== undefined) {
            send({ type: "moved", side: of, to: main.id });
            focusNext.current = main.id;
            return send({ type: "folded", key });
        }
        const item = itemOf(of, row.dataset.id);
        if (!item) return;
        const pop = target.closest(".pop");
        if (pop) return send(menu?.from === pop.id ? { type: "closed" } : { type: "opened", open: { type: "menu", from: pop.id, kind: "parts", item: item.id } });
        if (target.closest(".turn")) return show(of, item);
        send({ type: "moved", side: of, to: main.id });
        main.focus({ preventScroll: true });
        change(factFor(item));
    };
    const onKeyDown = (event: KeyboardEvent) => {
        const at = (event.target as Element).closest<HTMLElement>(".opt, .tick, .pop, .turn");
        const of = paneOf(event.target);
        if (!at || !of) return;
        const isOption = at.matches(".opt");
        const all = [...document.querySelectorAll<HTMLElement>(`#${of}-rows ${isOption ? ".opt" : ".tick"}`)];
        const line = at.closest<HTMLElement>(".r");
        const me = isOption ? at : line!.querySelector<HTMLElement>(".tick")!;
        const index = all.indexOf(me);
        const move = (to: HTMLElement) => {
            send({ type: "moved", side: of, to: to.id });
            to.focus();
        };
        const to = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: all.length - 1, PageDown: index + 12, PageUp: index - 12 }[event.key];
        if (to !== undefined) {
            event.preventDefault();
            const ids = rowIds.current[of];
            const edge = { Home: ids[0], End: ids[ids.length - 1] }[event.key];
            if (edge && !event.shiftKey && !document.getElementById(edge)) {
                send({ type: "moved", side: of, to: edge });
                focusNext.current = edge;
                return;
            }
            if (to >= all.length - 1) send({ type: "grown", side: of, total: ids.length });
            const next = all[Math.max(0, Math.min(all.length - 1, to))];
            if (isOption && event.shiftKey) {
                const item = itemOf(of, next.id.slice(of.length + 1));
                return item && pickRow(of, item, event, at.id.slice(of.length + 1));
            }
            return move(next);
        }
        if (isOption) {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            const item = itemOf(of, at.id.slice(of.length + 1));
            return item && pickRow(of, item, event);
        }
        const grown = line!.getAttribute("aria-expanded");
        if (at === me && ((event.key === "ArrowRight" && grown === "false") || (event.key === "ArrowLeft" && grown === "true"))) {
            event.preventDefault();
            focusNext.current = me.id;
            return send({ type: "folded", key: line!.dataset.fold ?? line!.querySelector<HTMLElement>("[data-fold]")!.dataset.fold! });
        }
        const level = Number(line!.getAttribute("aria-level") ?? 0);
        if (at === me && event.key === "ArrowLeft" && level > 1) {
            event.preventDefault();
            let up = line!.previousElementSibling;
            while (up && Number(up.getAttribute("aria-level")) >= level) up = up.previousElementSibling;
            const parent = up?.querySelector<HTMLElement>(".tick");
            return parent && move(parent);
        }
        if (at.matches(".name")) return;
        const cells = [...line!.querySelectorAll<HTMLElement>(".tick, .pop, .turn")];
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            cells[Math.max(0, Math.min(cells.length - 1, cells.indexOf(at) + (event.key === "ArrowRight" ? 1 : -1)))].focus();
        } else if (event.key === "Enter" && at === me && !event.ctrlKey) {
            event.preventDefault();
            const item = itemOf(of, line!.dataset.id);
            if (item) show(of, item);
        }
    };
    // Keys for the whole tool. A dialog or an open menu has its own.
    const onKeys = useRef<(event: globalThis.KeyboardEvent) => void>();
    onKeys.current = (event) => {
        if (menu || blank || document.querySelector("dialog[open], [role=dialog], [role=alertdialog], .busy")) return;
        const target = event.target as Element;
        const of = paneOf(target);
        const isCommand = event.ctrlKey || event.metaKey;
        const focus = (id: string) => document.getElementById(id)?.focus();
        if (isCommand && event.key.toLowerCase() === "k") {
            event.preventDefault();
            send({ type: "opened", open: { type: "finder", kind: "all" } });
        } else if (isCommand && event.key.toLowerCase() === "f") {
            event.preventDefault();
            focus(`${(lead && of) || (lead ? other(lead) : "what")}-find`);
        } else if (isCommand && event.key === "Enter") {
            event.preventDefault();
            if (isReady) onReview();
        } else if (event.key === "F6") {
            event.preventDefault();
            const list = (id: Side) => document.querySelector<HTMLElement>(`#${id}-rows [tabindex="0"]`) ?? document.querySelector<HTMLElement>(`#${id}-rows button`);
            const stops = [document.getElementById("load"), list("what"), list("who"), document.getElementById("review")];
            const zone = [".bar", "#what", "#who", ".say"].findIndex((selector) => target.closest(selector));
            stops[(zone + (event.shiftKey ? 3 : 1)) % 4]?.focus();
        } else if (event.key === "Escape") {
            if (of && find[of]) send({ type: "searched", side: of, text: "" });
            else if (lead) restart();
        }
    };
    useEffect(() => {
        const listen = (event: globalThis.KeyboardEvent) => onKeys.current?.(event);
        document.addEventListener("keydown", listen);
        return () => document.removeEventListener("keydown", listen);
    }, []);

    /* ---- menus ---- */
    /** isOn: whether it is chosen. Without it, it only does something. */
    const menuItem = (role: string, label: string, isOn: boolean | undefined, onPick: () => void) => (
        <button type="button" role={role} aria-checked={isOn} key={label} onClick={onPick}>
            {isOn !== undefined && <Icon name="check" />}
            {label}
        </button>
    );
    const closeMenu = (isBack = true) => {
        if (isBack && menu) focusNext.current = menu.from;
        send({ type: "closed" });
    };
    const menuContent = () => {
        if (menu?.kind === "discard")
            return (
                <>
                    {menuItem("menuitem", `Discard ${plural(total, "change")}`, undefined, () => {
                        send({ type: "closed" });
                        onDraft(new Map());
                        focusNext.current = "say";
                        say("Changes discarded.");
                    })}
                    {menuItem("menuitem", "Keep", undefined, () => closeMenu())}
                </>
            );
        if (menu && menu.kind !== "parts") {
            const { value, options, onPick } = choices(menu.kind);
            return options.map(({ id, name }) => menuItem("menuitemradio", name, id === value, () => {
                closeMenu();
                onPick(id);
            }));
        }
        const item = lead && itemOf(other(lead), menu?.item);
        if (!item || !parts || !lead) return null;
        const pairs = picked.map((one) => (lead === "what" ? { who: item, what: one } : { who: one, what: item })).filter((pair) => wantedRow(saved, draft, pair.who.id).has(pair.what.id));
        const partsOf = (pair: (typeof pairs)[number]) => wantedRow(saved, draft, pair.who.id).get(pair.what.id) ?? [];
        const options = new Map(pairs.flatMap((pair) => parts.options(pair.who, pair.what).map((option) => [option.id, option.name] as const)));
        return (
            <>
                <p>{parts.title}</p>
                {[...options].map(([id, name]) => {
                    const isOn = pairs.every((pair) => partsOf(pair).includes(id));
                    return menuItem("menuitemcheckbox", name, isOn, () => {
                        const next = pairs.reduce((rows, pair) => {
                            const now = partsOf(pair);
                            if (!parts.options(pair.who, pair.what).some((option) => option.id === id)) return rows;
                            return withParts(saved, rows, pair.who, pair.what.id, isOn ? now.filter((part) => part !== id) : [...now.filter((part) => part !== id), id]);
                        }, draft);
                        onDraft(next);
                        say(`${plural(countChanges(rules, changesOf(saved, next, allWho)), "change")} to review.`);
                        // Without any business unit the tick is gone, and with it the button of this menu.
                        if (!pairs.some((pair) => wantedRow(saved, next, pair.who.id).has(pair.what.id))) closeMenu();
                    });
                })}
            </>
        );
    };

    const hits = (which: "all" | "copy"): Hit[] => {
        const whoHits = tabs.flatMap((each) => each.items.map((item) => ({ item, note: item.group ? `${item.one}, ${item.group}` : item.one, tab: each.id })));
        if (which === "copy") return tab.items.filter((item) => !picked.includes(item)).map((item) => ({ item, note: plural(wantedRow(saved, draft, item.id).size, what.one) }));
        return [...what.items.map((item) => ({ item, note: item.from ? `${item.one}, ${item.from}` : item.one })), ...whoHits];
    };
    const onHit = (hit: Hit) => {
        const which = finder;
        send({ type: "closed" });
        if (which !== "copy") return show(hit.tab ? "who" : "what", hit.item, hit.tab);
        onDraft(same(rules, saved, draft, picked, hit.item, what.items));
        focusNext.current = "say";
    };

    if (blank)
        return (
            <>
                {children}
                <div className="blank">{blank}</div>
            </>
        );
    return (
        <>
            <div className="say" role="region" aria-label="What will happen">
                <h2 id="say" className={level === 2 ? "tall" : undefined} tabIndex={-1} ref={headline}>
                    <span>{level ? sentence.short : sentence.long}</span>
                </h2>
                <p id="sub">
                        {problem ? <b>{problem}</b> : detail.loss && <b>{detail.loss} </b>}
                        {!problem && detail.text}
                        {elsewhere > 0 && ` ${plural(elsewhere, said ? "other change" : "change")} waiting`}
                        {elsewhereLoss && (
                            <>
                                : <b>{elsewhereLoss}</b>
                            </>
                        )}
                        {elsewhere > 0 && "."}
                    </p>
                <div className="acts">
                    <button type="button" className="go" id="goto" aria-label="Go to anything, Ctrl K" onClick={() => send({ type: "opened", open: { type: "finder", kind: "all" } })}>
                        <Icon name="magnifying-glass" />
                        <span>Go to anything, Ctrl K</span>
                    </button>
                    {lead === "who" && (
                        <button type="button" className="btn" id="pickfirst" onClick={restart}>
                            {words.start.title}
                        </button>
                    )}
                    {lead === "who" && copyLabel && (
                        <button type="button" className="btn" id="same" aria-haspopup="dialog" onClick={() => send({ type: "opened", open: { type: "finder", kind: "copy" } })}>
                            <Icon name="copy" />
                            {copyLabel}
                        </button>
                    )}
                    {lead && actions?.(lead, picked)}
                    {total > 0 && (
                        <button
                            type="button"
                            className="btn"
                            id="discard"
                            aria-haspopup="menu"
                            aria-expanded={menu?.kind === "discard"}
                            onClick={() => send(menu?.kind === "discard" ? { type: "closed" } : { type: "opened", open: { type: "menu", from: "discard", kind: "discard" } })}
                        >
                            Discard
                        </button>
                    )}
                    <button type="button" className="btn dark" id="review" aria-disabled={!isReady} onClick={() => isReady && onReview()}>
                        {total ? `Review ${plural(total, "change")}` : "No changes yet"}
                    </button>
                </div>
            </div>
            {children}
            <div className="panes" data-lead={lead} ref={panes} onTransitionEnd={settled} onFocus={(event) => (focused.current = event.target as HTMLElement)} onClick={onClick} onKeyDown={onKeyDown} onMouseDown={(event) => event.shiftKey && event.preventDefault()}>
                {pane("what")}
                {pane("who")}
            </div>
            {menu && (
                <Menu from={menu.from} onClose={closeMenu} key={menu.from}>
                    {menuContent()}
                </Menu>
            )}
            {isFilter(finder) && (
                <Finder
                    id={base}
                    key={finder}
                    title={`Search ${choices(finder).options[0].name.toLowerCase()}`}
                    hits={choices(finder).options.map(({ id, name }) => ({ item: { id, name, one: "" }, note: id === choices(finder).value ? "chosen" : "" }))}
                    onHit={({ item }) => choices(finder).onPick(item.id)}
                    onClose={() => send({ type: "closed" })}
                />
            )}
            {finder && !isFilter(finder) && <Finder id={base} title={finder === "copy" ? `Same ${many(what.one)} as which ${tab.one}?` : "Go to anything"} hits={hits(finder)} onHit={onHit} onClose={() => send({ type: "closed" })} />}
            <p className="sr-only" id="live" aria-live="polite">
                {spoken}
            </p>
        </>
    );
}
