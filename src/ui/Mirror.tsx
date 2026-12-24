import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Finder, type Hit } from "./Finder";
import { Icon } from "./Icon";
import { capital, changesOf, countChanges, factOf, holders, listed, many, plural, rowOf, tally, toggle, wantedRow, withParts, withRow, type Change, type Fact, type Item, type Row, type Rows, type Rules, type Side } from "./rules";

// The screen of the Mirror design. Same file in every web tool: change it in the design, not here.

/** Rows that are drawn at first, and again each time the end comes near. Searching always looks at all of them. */
const PAGE = 300;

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
}

/** A filter that an item can be in several times, such as a solution. The tool keeps what is chosen, because it may have to read what is in it. */
export interface Scope {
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
    /** Before anything is picked: the headline, the line below it, what the empty side says, and the way round. */
    start: { title: string; text: string; empty: string; lookUp: string };
    plus: Record<Side, Verb>;
    less: Record<Side, Verb>;
    /** In the row: what happens to it. The side is the one that is picked. */
    row: Record<Side, { plus: string; less: string; moved?: string }>;
    /** The two groups of the list, by what is saved. The side is the one that is picked. */
    groups: Record<Side, (fact: Fact) => string>;
    /** Nothing changes yet: "Case Escalation is with 1 team". Gets the end of the sentence only. */
    idle: (said: Said) => string;
    /** The line below: who gains and who loses. loss is written in red, in front. */
    detail: (said: Said) => { loss?: string; text: string };
    /** Another headline than "[picked] [verb] [ticked]". */
    title?: (said: Said) => ReactNode | undefined;
    /** Another word in the row than row.plus and row.less. */
    rowWord?: (fact: Fact, said: Pick<Said, "side" | "picked">) => { text: string; isLoss?: boolean } | undefined;
    /** For a role that nobody has. */
    nobody: string;
    /** Head of the column that lists what else a row has, by the side that has the ticks. */
    also: Record<Side, string>;
    /** What a row of "who" says about itself while it is picked from. Without it: "3 roles". */
    holds?: (item: Item, row: Row) => string;
}

export interface MirrorProps {
    what: { label: string; one: string; items: readonly Item[] };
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
    /** One more filter for each side. */
    scopes?: Partial<Record<Side, Scope>>;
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
const other = (side: Side): Side => (side === "what" ? "who" : "what");
const NOTHING: readonly Item[] = [];
/** The filters beside the search. */
type Filter = "group" | "state" | "scope-what" | "scope-who";
const isFilter = (kind?: string): kind is Filter => kind === "group" || kind === "state" || Boolean(kind?.startsWith("scope-"));
/** A longer list of choices opens with a search. */
const MENU = 12;
/** Names of roles in a cell. The count stands in front, because the end of a long list is cut off. */
const FEW = 3;
const byText = (left: string | number, right: string | number) => (typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right)));

/** The words of a search. All of them have to be somewhere in the row. */
const wordsIn = (text: string) => text.toLocaleLowerCase().split(/\s+/).filter(Boolean);
/** "14 roles: Account Auditor, Basic User, ...", with those that are searched for in front. */
function counted(items: readonly Item[], one: string, search: string): string {
    const query = wordsIn(search);
    const isHit = (item: Item) => query.some((word) => item.name.toLocaleLowerCase().includes(word));
    const names = (query.length ? [...items].sort((left, right) => Number(isHit(right)) - Number(isHit(left))) : items).map((item) => item.name);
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
    const [tabId, setTabId] = useState(tabs[0].id);
    const tab = tabs.find((one) => one.id === tabId) ?? tabs[0];
    const [side, setSide] = useState<Side>();
    const [pickedIds, setPickedIds] = useState<readonly string[]>([]);
    const [find, setFind] = useState<Record<Side, string>>({ what: "", who: "" });
    const [group, setGroup] = useState("");
    const [kind, setKind] = useState("");
    const [state, setState] = useState("");
    const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
    const [sort, setSort] = useState({ column: 0, isDown: false });
    const [limit, setLimit] = useState<Record<Side, number>>({ what: PAGE, who: PAGE });
    /** The row that the Tab key goes to, by side. */
    const [active, setActive] = useState<Partial<Record<Side, string>>>({});
    const [menu, setMenu] = useState<{ from: string; kind: Filter | "parts"; item?: Item }>();
    const [finder, setFinder] = useState<"all" | "who" | "copy" | Filter>();
    const [spoken, setSpoken] = useState("");
    const isNarrow = useNarrow();
    const anchor = useRef<string>();
    const focusNext = useRef<string>();
    const panes = useRef<HTMLDivElement>(null);
    const headline = useRef<HTMLHeadingElement>(null);

    const allWho = useMemo(() => tabs.flatMap((one) => one.items), [tabs]);
    const picked = useMemo(() => {
        if (!side || !pickedIds.length) return NOTHING;
        const ids = new Set(pickedIds);
        return (side === "what" ? what.items : allWho).filter((item) => ids.has(item.id));
    }, [side, pickedIds, what.items, allWho]);
    const lead = picked.length ? side : undefined;
    const have = useMemo(() => holders(saved, draft, allWho), [saved, draft, allWho]);
    const changes = useMemo(() => changesOf(saved, draft, allWho), [saved, draft, allWho]);
    const total = useMemo(() => countChanges(rules, changes), [rules, changes]);
    const changed = useMemo(() => new Set(changes.flatMap((change) => [change.who.id, change.whatId])), [changes]);

    const source = (of: Side) => (of === "what" ? what.items : tab.items);
    const nameOf = useMemo(() => new Map(what.items.map((item) => [item.id, item.name])), [what.items]);
    /** Everything that a row shows, for the search. By what is saved, so that a tick never hides its own row. */
    const texts = useMemo(() => new Map<string, string>(), [what.items, tab, saved]);
    const textOf = (item: Item) => {
        let text = texts.get(item.id);
        if (text === undefined) {
            const isWho = !nameOf.has(item.id);
            const cells = isWho ? [...tab.columns.map((column) => column.value(item)).filter((value) => typeof value === "string"), ...[...rowOf(saved, item.id).keys()].map((id) => nameOf.get(id) ?? "")] : [];
            text = [item.name, item.group, item.mark, ...(item.places ?? []), ...cells].join("\n").toLocaleLowerCase();
            texts.set(item.id, text);
        }
        return text;
    };
    const shown = useMemo(() => {
        const seen = (of: Side) => {
            const query = wordsIn(find[of]);
            const scope = scopes?.[of];
            return source(of).filter((item) => {
                if (query.length) {
                    const text = textOf(item);
                    if (!query.every((word) => text.includes(word))) return false;
                }
                if (scope?.value && !scope.has(item)) return false;
                if (of === "what") return true;
                if (group && !(item.places ?? [item.group]).includes(group)) return false;
                return (!kind || item.one === kind) && (!state || lead !== "what" || !tree || tree.states[state](item, picked));
            });
        };
        return { what: seen("what"), who: seen("who") };
    }, [what.items, tab, find, group, kind, state, lead, picked, tree, scopes, texts]);
    const isFiltered = (of: Side) => Boolean(find[of].trim() || scopes?.[of]?.value || (of === "who" && (group || kind || state)));

    const say = (text: string) => setSpoken((now) => (now === text ? `${text}\u00a0` : text));
    const dom = (of: Side, id: string) => `${of}-${id}`;

    useLayoutEffect(() => {
        const id = focusNext.current;
        if (!id) return;
        focusNext.current = undefined;
        const target = document.getElementById(id);
        target?.focus({ preventScroll: true });
        target?.scrollIntoView?.({ block: "nearest" });
    });

    /* ---- picking ---- */
    const pick = (of: Side, items: readonly Item[], focus?: string) => {
        if (of !== lead) {
            setSort({ column: 0, isDown: false });
            panes.current?.querySelector(`#${other(of)}-rows`)?.scrollTo?.(0, 0);
            setActive((now) => ({ ...now, [other(of)]: undefined }));
            setLimit((now) => ({ ...now, [other(of)]: PAGE }));
        }
        setSide(items.length ? of : undefined);
        setPickedIds(items.map((item) => item.id));
        if (focus) {
            setActive((now) => ({ ...now, [of]: focus }));
            focusNext.current = focus;
        }
    };
    const restart = () => {
        const id = lead === "what" ? dom("what", picked[0].id) : undefined;
        pick("what", []);
        focusNext.current = id ?? active.what ?? (shown.what[0] && dom("what", shown.what[0].id));
        if (focusNext.current) setActive((now) => ({ ...now, what: focusNext.current }));
    };
    const show = (of: Side, item: Item, tabOf?: string) => {
        setFind({ what: "", who: "" });
        setGroup("");
        setKind("");
        setState("");
        // Nothing may hide the row that was asked for.
        const scope = scopes?.[of];
        if (scope?.value && !scope.has(item)) scope.onPick("");
        if (tabOf) setTabId(tabOf);
        // A row far down is not drawn yet.
        setLimit((now) => ({ ...now, [of]: Math.max(PAGE, source(of).length) }));
        anchor.current = item.id;
        pick(of, [item], dom(of, item.id));
    };
    const pickRow = (of: Side, item: Item, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
        const list = shown[of];
        const from = list.findIndex((row) => row.id === anchor.current);
        const id = dom(of, item.id);
        if (lead && lead !== of) {
            anchor.current = item.id;
            return pick(of, [item], id);
        }
        if (event.shiftKey && from >= 0) {
            const to = list.indexOf(item);
            return pick(of, list.slice(Math.min(from, to), Math.max(from, to) + 1), id);
        }
        anchor.current = item.id;
        const isMore = event.ctrlKey || event.metaKey;
        pick(of, isMore ? (picked.includes(item) ? picked.filter((row) => row !== item) : [...picked, item]) : [item], id);
    };

    useEffect(() => {
        if (!opening) return;
        const items = (opening.side === "what" ? what.items : allWho).filter((item) => opening.ids.includes(item.id));
        if (opening.tab) setTabId(opening.tab);
        if (items.length) pick(opening.side, items, dom(opening.side, items[0].id));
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
        const value = own[Math.min(sort.column, own.length - 1)].sortBy;
        const query = wordsIn(find[other(lead)]);
        const isNamed = (fact: Fact) => query.every((word) => fact.item.name.toLocaleLowerCase().includes(word));
        return list.sort((left, right) => Number(right.item.isFirst ?? false) - Number(left.item.isFirst ?? false) || (query.length ? Number(isNamed(right)) - Number(isNamed(left)) : 0) || byText(value(left), value(right)) * (sort.isDown ? -1 : 1) || left.item.name.localeCompare(right.item.name));
        // columnsOf only depends on these.
    }, [saved, draft, picked, lead, shown, sort, isNarrow, tabId, rules, words]);

    function alsoOf(fact: Fact): string {
        const ids = new Set(pickedIds);
        if (lead === "what") {
            // What it has now of those that take each other's place.
            if (rules.isSwap) return what.items.filter((item) => rowOf(saved, fact.item.id).has(item.id) && picked.some((one) => rules.isSwap!(item, one))).map((item) => item.name).join(", ");
            const row = wantedRow(saved, draft, fact.item.id);
            return counted(what.items.filter((item) => row.has(item.id) && (tree || !ids.has(item.id))), what.one, find.who);
        }
        return counted((have.get(fact.item.id) ?? []).filter((item) => !ids.has(item.id) && (tree || item.one === tab.one)), tab.one, find.what);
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
        const also: Drawn[] = isNarrow || !words.also[of] ? [] : [{ header: words.also[of], width: of === "who" ? "22%" : "27%", className: "also", sortBy: alsoOf, text: alsoOf }];
        const from: Drawn[] = parts ? [{ header: parts.headers[of], width: of === "who" ? "172px" : "200px", isParts: true, sortBy: (fact) => partText(fact) }] : [];
        const own: Drawn[] =
            of === "who"
                ? tab.columns.filter((column) => !(isNarrow && column.isOptional)).map((column) => ({ header: column.header, width: column.width, sortBy: (fact) => column.value(fact.item), text: (fact) => { const value = column.value(fact.item); return typeof value === "number" ? value.toLocaleString() : value; }, className: tab.items.length && typeof column.value(tab.items[0]) === "number" ? "num" : undefined }))
                : tree
                  ? []
                  : [{ header: tab.label, width: "88px", className: "num", sortBy: (fact) => countIn(fact.item), text: (fact) => countIn(fact.item).toLocaleString() }];
        // In the tree the kind of a row says more than anything else.
        return tree ? [name, ...own.slice(0, 1), ...also, ...own.slice(1)] : [name, ...also, ...own, ...from];
    }
    const countIn = (item: Item) => (have.get(item.id) ?? []).filter((one) => one.one === tab.one).length;
    function partText(fact: Fact): string {
        const wanted = fact.wanted.filter((one) => one !== undefined);
        if (!parts || !wanted.length) return "";
        const texts = new Set(wanted.map((one) => (one.length > 2 ? `${one.length} units` : listed(one.map(parts.nameOf)))));
        return texts.size > 1 ? "Different" : [...texts][0];
    }

    const change = (fact: Fact) => {
        if (!lead) return;
        const next = toggle(rules, saved, draft, picked, lead, fact);
        onDraft(next);
        const now = factOf(saved, next, picked, lead, fact.item);
        const count = countChanges(rules, changesOf(saved, next, allWho));
        say(`${fact.item.name}: ${wordOf(now).text || (now.on ? "ticked, no change" : "not ticked, no change")}. ${plural(count, "change")} to review.`);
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
        return { text: fact.item.mark ?? "", isLoss: Boolean(fact.item.mark) };
    }

    const said = useMemo((): Said | undefined => {
        if (!lead) return undefined;
        const ids = new Set(pickedIds);
        const list = lead === "what" ? allWho : what.items;
        return { side: lead, picked, facts: list.map((item) => factOf(saved, draft, picked, lead, item)), changes: changes.filter((one) => ids.has(lead === "what" ? one.whatId : one.who.id)) };
    }, [lead, picked, saved, draft, changes, allWho, what.items]);

    const sentence = useMemo((): ReactNode => {
        if (!said || !lead) return words.start.title;
        const special = words.title?.(said);
        if (special) return special;
        const one = picked[0].one;
        const [plus, less] = [said.facts.filter((fact) => fact.plus), said.facts.filter((fact) => fact.less)];
        const moved = said.facts.filter((fact) => fact.isMoved && !fact.plus && !fact.less);
        const touched = picked.filter((_, index) => said.facts.some((fact) => Boolean(fact.wanted[index]) !== Boolean(fact.before[index]))).length;
        const isPart = picked.length > 1 && touched > 0 && touched < picked.length;
        const isUneven = picked.length > 1 && plus.length > 0 && less.length > 0 && picked.some((_, index) => plus.some((fact) => fact.wanted[index] && !fact.before[index]) !== less.some((fact) => fact.before[index] && !fact.wanted[index]));
        const subject = picked.length === 1 ? picked[0].name : isPart && !isUneven ? `${touched} of ${plural(picked.length, one)}` : plural(picked.length, one);
        const sum = (list: Fact[], key: "plus" | "less") => list.reduce((all, fact) => all + fact[key], 0);
        if (isUneven)
            return (
                <>
                    {subject}: <ins>{sum(plus, "plus")} added</ins>, <del>{sum(less, "less")} removed</del>
                </>
            );
        const verb = picked.length > 1 && !(isPart && touched === 1) ? 1 : 0;
        const names = (list: Fact[], isMore: boolean) => tally(list.map((fact) => fact.item), { more: isMore && lead === "what" && said.facts.some((fact) => fact.was) ? "more " : "" });
        const phrases: ReactNode[] = [];
        if (plus.length) phrases.push(<>{words.plus[lead][verb]} <ins>{names(plus, true)}</ins></>);
        if (less.length && words.less[lead][verb]) phrases.push(<>{words.less[lead][verb]} <del>{names(less, false)}</del></>);
        if (moved.length) phrases.push(<>{verb ? "change" : "changes"} the business unit for <ins>{names(moved, false)}</ins></>);
        if (!phrases.length) return `${subject} ${words.idle(said)}`;
        return (
            <>
                {subject}{" "}
                {phrases.map((phrase, index) => (
                    <span key={index}>
                        {index > 0 && (index === phrases.length - 1 ? " and " : ", ")}
                        {phrase}
                    </span>
                ))}
            </>
        );
    }, [said, words]);
    const detail = said ? words.detail(said) : { text: words.start.text };
    const elsewhere = total - (said ? countChanges(rules, [...said.changes]) : 0);
    const isReady = total > 0 && !problem;

    // The picked rows and their sentence, once they are on screen.
    const heard = useRef<string>();
    useEffect(() => {
        const now = `${lead ?? ""}${pickedIds.join()}`;
        if (heard.current !== undefined && heard.current !== now && lead) say(`${headline.current?.textContent}. ${facts.length.toLocaleString()} to tick below.`);
        heard.current = now;
    }, [lead, pickedIds, facts.length]);

    /* ---- drawing ---- */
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
        if (filter === "group") {
            const values = [...new Set(tab.items.flatMap((item) => item.places ?? [item.group ?? ""]))].filter(Boolean).sort((left, right) => left.localeCompare(right));
            return { value: group, options: [{ id: "", name: tab.filter ?? "All" }, ...values.map((name) => ({ id: name, name }))], onPick: setGroup };
        }
        if (filter === "state") return { value: state, options: [{ id: "", name: "Any state" }, ...Object.keys(tree?.states ?? {}).map((name) => ({ id: name, name }))], onPick: setState };
        const { label, options, value, onPick } = scopes![filter === "scope-what" ? "what" : "who"]!;
        return { value, options: [{ id: "", name: label }, ...options], onPick };
    };
    const drop = (filter: Filter) => {
        const { value, options } = choices(filter);
        const isLong = options.length > MENU;
        const label = options.find((option) => option.id === value)?.name ?? options[0].name;
        return (
            <button type="button" className={`unitpick${value ? " set" : ""}`} id={`pick-${filter}`} aria-haspopup={isLong ? "dialog" : "menu"} aria-expanded={isLong ? undefined : menu?.kind === filter} aria-label={`Filter: ${label}`} onClick={() => (isLong ? setFinder(filter) : setMenu(menu?.kind === filter ? undefined : { from: `pick-${filter}`, kind: filter }))}>
                <span>{label}</span>
                <Icon name="caret-down" />
            </button>
        );
    };

    const pane = (of: Side) => {
        const isAsking = !lead && of === "who";
        const role = lead ? (lead === of ? "lead" : "answer") : isAsking ? "wait" : "answer";
        const one = of === "what" ? what.one : tab.one;
        const label = of === "what" ? what.label : tab.label;
        return (
            <section className={`pane ${role}`} id={of} key={of}>
                <div className="head">
                    {of === "what" ? (
                        <h3 id="what-title">{label}</h3>
                    ) : (
                        <>
                            {!(isAsking && tree) &&
                                (tree
                                    ? seg([["", "All"], ...tree.kinds], kind, setKind, "type-")
                                    : seg(tabs.map((each) => [each.id, each.label] as const), tab.id, switchTab, "tab-"))}
                            <h3 className="sr-only" id="who-title">
                                {label}
                            </h3>
                        </>
                    )}
                </div>
                {!isAsking && (
                    <div className="tools">
                        <label className="find">
                            <Icon name="magnifying-glass" />
                            <span className="sr-only">Search {label.toLowerCase()}</span>
                            <input
                                id={`${of}-find`}
                                type="search"
                                autoComplete="off"
                                placeholder={of === "who" && tree ? `Search names, tables, roles` : `Search ${plural(source(of).length, one)}`}
                                value={find[of]}
                                onChange={(event) => {
                                    setFind({ ...find, [of]: event.target.value });
                                    setLimit({ ...limit, [of]: PAGE });
                                }}
                            />
                        </label>
                        {scopes?.[of] && drop(`scope-${of}`)}
                        {of === "who" && tab.filter && drop("group")}
                        {of === "who" && tree && lead === "what" && drop("state")}
                    </div>
                )}
                <div className="rows" id={`${of}-rows`} onScroll={grow(of)}>
                    {isAsking ? (
                        <div className="first">
                            <p>{words.start.empty}</p>
                            <button type="button" className="btn" id="lookup" onClick={() => setFinder("who")}>
                                <Icon name="magnifying-glass" />
                                {words.start.lookUp}
                            </button>
                        </div>
                    ) : lead && lead !== of ? (
                        of === "who" && tree ? drawTree() : drawTable(of)
                    ) : (
                        drawChoices(of)
                    )}
                </div>
                {!isAsking && (
                    <p className="tip" id={`${of}-tip`}>
                        {(lead ?? "what") === of ? "Ctrl or Shift selects several" : `Space ticks. The arrow or Enter ${of === "who" ? `shows all ${many(what.one)} of that` : "goes to that"} ${one}.`}
                    </p>
                )}
            </section>
        );
    };

    function switchTab(id: string) {
        const next = tabs.find((each) => each.id === id)!;
        setTabId(id);
        setFind({ ...find, who: "" });
        setGroup("");
        setSort({ column: 0, isDown: false });
        setLimit({ ...limit, who: PAGE });
        setActive({ ...active, who: undefined });
        // The picked role stays. A picked team has no place in the list of users.
        if (lead === "who") setPickedIds(next.items.length ? [next.items[0].id] : []);
    }

    const grow = (of: Side) => (event: { currentTarget: HTMLElement }) => {
        const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
        if (scrollTop + 2 * clientHeight > scrollHeight && limit[of] < source(of).length) setLimit({ ...limit, [of]: limit[of] + PAGE });
    };

    const nothing = (of: Side) => (
        <p className="none">
            {source(of).length ? "Nothing matches. " : "There are none. "}
            {isFiltered(of) && (
                <button
                    type="button"
                    className="link"
                    id="clear"
                    onClick={() => {
                        setFind({ ...find, [of]: "" });
                        scopes?.[of]?.onPick("");
                        if (of === "who") {
                            setGroup("");
                            setKind("");
                            setState("");
                        }
                        focusNext.current = `${of}-find`;
                    }}
                >
                    Clear filters
                </button>
            )}
        </p>
    );

    function drawChoices(of: Side) {
        const list = shown[of];
        if (!list.length) return nothing(of);
        const stop = list.some((item) => dom(of, item.id) === active[of]) ? active[of] : dom(of, (list.find((item) => picked.includes(item)) ?? list[0]).id);
        return (
            <div role="listbox" aria-multiselectable="true" aria-labelledby={`${of}-title`} id={`${of}-list`}>
                {list.slice(0, limit[of]).map((item, index) => {
                    const note = of === "who" ? (words.holds?.(item, wantedRow(saved, draft, item.id)) ?? (plural(wantedRow(saved, draft, item.id).size, what.one))) : tally(have.get(item.id) ?? [], { countsOnly: true }).replace(" and ", ", ") || words.nobody;
                    return (
                        <div key={item.id} className="opt" role="option" id={dom(of, item.id)} aria-selected={picked.includes(item)} aria-posinset={index + 1} aria-setsize={list.length} tabIndex={dom(of, item.id) === stop ? 0 : -1}>
                            <span>
                                <Marked text={item.name} search={find[of]} />
                            </span>
                            {changed.has(item.id) && (
                                <>
                                    <i />
                                    <span className="sr-only">, has changes</span>
                                </>
                            )}
                            <small>
                                {item.mark && (
                                    <>
                                        <span className="bad">{item.mark}</span>,{" "}
                                    </>
                                )}
                                {note}
                            </small>
                        </div>
                    );
                })}
            </div>
        );
    }

    const tickCell = (fact: Fact, id: string, isStop: boolean) => {
        const word = wordOf(fact);
        return (
            <button type="button" className="tick" role="checkbox" id={id} aria-checked={fact.on === picked.length ? true : fact.on ? "mixed" : false} tabIndex={isStop ? 0 : -1}>
                <span className="box" aria-hidden="true">
                    <Icon name="check" className="y" />
                    <Icon name="minus" className="m" />
                </span>
                <b>
                    <Marked text={fact.item.name} search={find[other(lead!)]} />
                </b>
                <em className={word.isLoss ? "bad" : undefined}>{word.text}</em>
            </button>
        );
    };
    const cellOf = (column: Drawn, fact: Fact, id: string) => {
        if (column.isParts) {
            const text = partText(fact);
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
        const label = of === "who" ? `Show all ${many(what.one)} of ${item.name}` : `Go to ${item.name}`;
        return (
            <td role="gridcell">
                <button type="button" className="turn" id={`t-${id}`} tabIndex={-1} aria-label={label} title={label}>
                    <Icon name={of === "who" ? "arrow-left" : "arrow-right"} />
                </button>
            </td>
        );
    };
    const tone = (fact: Fact) => (fact.plus || (fact.isMoved && !fact.less) ? "plus" : fact.less ? "less" : "");
    const heads = (list: Drawn[], first?: ReactNode) => (
        <thead>
            <tr role="row">
                {list.map((column, index) => (
                    <th role="columnheader" scope="col" key={column.header} className={column.className} aria-sort={first !== undefined ? undefined : sort.column === index ? (sort.isDown ? "descending" : "ascending") : "none"}>
                        {first !== undefined ? (
                            <>
                                <span>{column.header}</span>
                                {index === 0 && first}
                            </>
                        ) : (
                            <button type="button" id={`h-${index}`} data-sort={index}>
                                {column.header}
                                {sort.column === index && <Icon name={sort.isDown ? "caret-down" : "caret-up"} />}
                            </button>
                        )}
                    </th>
                ))}
                <th role="columnheader">
                    <span className="sr-only">Other way round</span>
                </th>
            </tr>
        </thead>
    );
    const widths = (list: Drawn[]) => (
        <colgroup>
            {list.map((column) => (
                <col key={column.header} style={{ width: column.width }} />
            ))}
            <col style={{ width: "44px" }} />
        </colgroup>
    );
    const bulk = (list: readonly Fact[], id: string) => (
        <button type="button" className="link" id={`bulk-${id}`} onClick={() => changeAll(list)}>
            {list.every((fact) => fact.on === picked.length) ? "Untick" : "Tick"} all {list.length.toLocaleString()} shown
        </button>
    );

    function drawTable(of: Side) {
        if (!facts.length) return nothing(of);
        const columns = columnsOf(of);
        const groups = new Map<string, Fact[]>();
        for (const fact of [...facts].sort((left, right) => Number(right.was) - Number(left.was))) {
            const title = words.groups[lead!](fact);
            const own = groups.get(title);
            if (own) own.push(fact);
            else groups.set(title, [fact]);
        }
        const ordered = [...groups.values()].flat();
        const stop = ordered.some((fact) => dom(of, fact.item.id) === active[of]) ? active[of] : dom(of, ordered[0].item.id);
        let left = limit[of];
        return (
            <table role="grid" aria-labelledby={`${of}-title`} aria-rowcount={facts.length}>
                {widths(columns)}
                {heads(columns)}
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
                    <tr className={`r l${level} ${tone(fact)}`} role="row" aria-level={level} aria-expanded={key ? isOpen(key) : undefined} data-id={fact.item.id} key={id}>
                        <td role="gridcell">
                            <div className="cell">
                                {before}
                                {tickCell(fact, id, isStop)}
                            </div>
                        </td>
                        {columns.slice(1).map((column) => cellOf(column, fact, id))}
                        {turnCell("who", fact.item, id)}
                    </tr>
                ),
            });
        const inside = new Map<string, Fact[]>();
        for (const fact of facts)
            for (const place of fact.item.places ?? []) {
                if (tree!.places.some((each) => each.name === place && each.item?.id === fact.item.id)) continue;
                const own = inside.get(place);
                if (own) own.push(fact);
                else inside.set(place, [fact]);
            }
        tree!.places.forEach(({ name, item }, index) => {
            if (group && group !== name) return;
            const own = inside.get(name) ?? [];
            const top = item && hits.get(item.id);
            if (!own.length && !top) return;
            if (top) entry(top, `${dom("who", top.item.id)}_${index}`, 1, own.length ? fold(name, name) : <i className="fold" />, own.length ? name : undefined);
            else plain(`g-${index}`, 1, name, name, "", undefined);
            if (!own.length || !isOpen(name)) return;
            const groups = [...new Set(own.map((fact) => fact.item.group ?? ""))].sort((left, right) => Number(right === "Dashboards") - Number(left === "Dashboards") || left.localeCompare(right));
            groups.forEach((title, at) => {
                const list = own.filter((fact) => (fact.item.group ?? "") === title).sort((left, right) => left.item.one.localeCompare(right.item.one) || left.item.name.localeCompare(right.item.name));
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
        const stop = rows.some((row) => row.id === active.who) ? active.who : rows[0].id;
        const keys = () => tab.items.flatMap((item) => (item.places ?? []).map((place) => `${place}/${item.group ?? ""}`));
        return (
            <table role="treegrid" aria-labelledby="who-title">
                {widths(columns)}
                {heads(
                    columns,
                    <>
                        {!find.who.trim() && (
                            <button type="button" className="link" id="foldall" onClick={() => setFolded(folded.size ? new Set() : new Set(keys()))}>
                                {folded.size ? "Expand all" : "Collapse all"}
                            </button>
                        )}
                        {isFiltered("who") && facts.length > 1 && bulk(facts, "0")}
                    </>,
                )}
                <tbody>{rows.slice(0, limit.who).map((row) => row.element(row.id === stop))}</tbody>
            </table>
        );
    }

    /* ---- mouse and keyboard ---- */
    const paneOf = (target: EventTarget) => (target as Element).closest<HTMLElement>(".pane")?.id as Side | undefined;
    const itemOf = (of: Side, id?: string) => source(of).find((item) => item.id === id);
    const flip = (key: string) => {
        const next = new Set(folded);
        if (!next.delete(key)) next.add(key);
        setFolded(next);
    };
    const onClick = (event: MouseEvent) => {
        const target = event.target as Element;
        const of = paneOf(target);
        if (!of) return;
        const option = target.closest(".opt");
        if (option) {
            const item = itemOf(of, option.id.slice(of.length + 1));
            return item && pickRow(of, item, event);
        }
        const sorter = target.closest<HTMLElement>("[data-sort]")?.dataset.sort;
        if (sorter) return setSort({ column: Number(sorter), isDown: sort.column === Number(sorter) && !sort.isDown });
        const row = target.closest<HTMLElement>(".r");
        if (!row) return;
        const main = row.querySelector<HTMLElement>(".tick")!;
        const key = target.closest<HTMLElement>("[data-fold]")?.dataset.fold;
        if (key !== undefined) {
            setActive({ ...active, [of]: main.id });
            focusNext.current = main.id;
            return flip(key);
        }
        const item = itemOf(of, row.dataset.id);
        if (!item) return;
        const pop = target.closest(".pop");
        if (pop) return setMenu(menu?.from === pop.id ? undefined : { from: pop.id, kind: "parts", item });
        if (target.closest(".turn")) return show(of, item);
        setActive({ ...active, [of]: main.id });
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
            setActive({ ...active, [of]: to.id });
            to.focus();
        };
        const to = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: all.length - 1, PageDown: index + 12, PageUp: index - 12 }[event.key];
        if (to !== undefined) {
            event.preventDefault();
            if (to >= all.length - 1 && limit[of] < source(of).length) setLimit({ ...limit, [of]: limit[of] + PAGE });
            const next = all[Math.max(0, Math.min(all.length - 1, to))];
            if (isOption && event.shiftKey) {
                anchor.current ??= at.id.slice(of.length + 1);
                const item = itemOf(of, next.id.slice(of.length + 1));
                return item && pickRow(of, item, event);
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
            return flip(line!.dataset.fold ?? line!.querySelector<HTMLElement>("[data-fold]")!.dataset.fold!);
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
            setFinder("all");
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
            if (of && find[of]) setFind({ ...find, [of]: "" });
            else if (lead) restart();
        }
    };
    useEffect(() => {
        const listen = (event: globalThis.KeyboardEvent) => onKeys.current?.(event);
        document.addEventListener("keydown", listen);
        return () => document.removeEventListener("keydown", listen);
    }, []);

    /* ---- menus ---- */
    const menuItem = (role: string, label: string, isOn: boolean, onPick: () => void) => (
        <button type="button" role={role} aria-checked={isOn} key={label} onClick={onPick}>
            <Icon name="check" />
            {label}
        </button>
    );
    const closeMenu = (isBack = true) => {
        if (isBack && menu) focusNext.current = document.getElementById(menu.from) ? menu.from : menu.from.replace(/^u-/, "");
        setMenu(undefined);
    };
    const choose = (set: (value: string) => void, value: string) => () => {
        set(value);
        setLimit({ ...limit, who: PAGE });
        closeMenu();
    };
    const menuContent = () => {
        if (menu && menu.kind !== "parts") {
            const { value, options, onPick } = choices(menu.kind);
            return options.map(({ id, name }) => menuItem("menuitemradio", name, id === value, choose(onPick, id)));
        }
        const item = menu?.item;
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

    const hits = (which: "all" | "who" | "copy"): Hit[] => {
        const whoHits = tabs.flatMap((each) => each.items.map((item) => ({ item, note: item.group ? `${item.one}, ${item.group}` : item.one, tab: each.id })));
        if (which === "copy") return tab.items.filter((item) => !picked.includes(item)).map((item) => ({ item, note: plural(wantedRow(saved, draft, item.id).size, what.one) }));
        return which === "who" ? whoHits : [...what.items.map((item) => ({ item, note: item.one })), ...whoHits];
    };
    const onHit = (hit: Hit) => {
        const which = finder;
        setFinder(undefined);
        if (which !== "copy") return show(hit.tab ? "who" : "what", hit.item, hit.tab);
        // From the own business unit of the other one becomes from the own business unit of this one.
        const model = wantedRow(saved, draft, hit.item.id);
        onDraft(
            picked.reduce((rows, who) => {
                const row = new Map(
                    [...model].flatMap(([whatId, from]) => {
                        const item = what.items.find((one) => one.id === whatId);
                        if (!item) return [];
                        const known = rowOf(saved, who.id).get(whatId);
                        const isOwn = rules.fresh && from.join() === rules.fresh(hit.item, item).join();
                        return [[whatId, known ?? (isOwn ? rules.fresh!(who, item) : from)] as const];
                    }),
                );
                return withRow(saved, rows, who.id, row);
            }, draft),
        );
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
                <div>
                    <h2 id="say" tabIndex={-1} ref={headline}>
                        {sentence}
                    </h2>
                    <p id="sub">
                        {problem ? <b>{problem}</b> : detail.loss && <b>{detail.loss} </b>}
                        {!problem && detail.text}
                        {elsewhere > 0 && ` ${plural(elsewhere, said ? "other change" : "change")} waiting.`}
                    </p>
                </div>
                <div className="acts">
                    <button type="button" className="go" id="goto" aria-label="Go to anything, Ctrl K" onClick={() => setFinder("all")}>
                        <Icon name="magnifying-glass" />
                        <span>Go to anything, Ctrl K</span>
                    </button>
                    {lead === "who" && (
                        <button type="button" className="btn" id="pickfirst" onClick={restart}>
                            {words.start.title}
                        </button>
                    )}
                    {lead === "who" && copyLabel && (
                        <button type="button" className="btn" id="same" aria-haspopup="dialog" onClick={() => setFinder("copy")}>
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
                            onClick={() => {
                                onDraft(new Map());
                                headline.current?.focus();
                                say("Changes discarded.");
                            }}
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
            <div className="panes" data-lead={lead} ref={panes} onClick={onClick} onKeyDown={onKeyDown} onMouseDown={(event) => event.shiftKey && event.preventDefault()}>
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
                    onHit={({ item }) => {
                        choose(choices(finder).onPick, item.id)();
                        setFinder(undefined);
                    }}
                    onClose={() => setFinder(undefined)}
                />
            )}
            {finder && !isFilter(finder) && <Finder id={base} title={finder === "copy" ? `Same ${many(what.one)} as which ${tab.one}?` : finder === "who" ? words.start.lookUp : "Go to anything"} hits={hits(finder)} onHit={onHit} onClose={() => setFinder(undefined)} />}
            <p className="sr-only" id="live" aria-live="polite">
                {spoken}
            </p>
        </>
    );
}

/** The arrow keys move and choose within a group of radio buttons. */
export function arrows(event: KeyboardEvent<HTMLElement>) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
    const next = all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length];
    next.focus();
    if (event.currentTarget.getAttribute("role") === "radiogroup") next.click();
}

function Menu({ from, onClose, children }: { from: string; onClose: (isBack?: boolean) => void; children: ReactNode }) {
    const box = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const menu = box.current;
        const button = document.getElementById(from);
        if (!menu || !button) return;
        const { left, top, bottom } = button.getBoundingClientRect();
        menu.style.left = `${Math.max(8, Math.min(left, innerWidth - menu.offsetWidth - 8))}px`;
        menu.style.top = `${bottom + 5 + menu.offsetHeight > innerHeight ? Math.max(8, top - menu.offsetHeight - 5) : bottom + 5}px`;
        (menu.querySelector<HTMLElement>("[aria-checked=true]") ?? menu.querySelector<HTMLElement>("button"))?.focus();
        const away = (event: PointerEvent) => !(event.target as Element).closest(`.menu, [id="${from}"]`) && onClose(false);
        // Scrolled away from its button.
        const moved = () => Math.abs(button.getBoundingClientRect().top - top) > 1 && onClose(false);
        document.addEventListener("pointerdown", away);
        document.addEventListener("scroll", moved, true);
        return () => {
            document.removeEventListener("pointerdown", away);
            document.removeEventListener("scroll", moved, true);
        };
    }, [from]);
    return (
        <div
            className="menu"
            role="menu"
            aria-label={document.getElementById(from)?.getAttribute("aria-label") ?? undefined}
            id="menu"
            ref={box}
            onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key !== "Escape" && event.key !== "Tab") return arrows(event);
                event.preventDefault();
                onClose();
            }}
        >
            {children}
        </div>
    );
}
