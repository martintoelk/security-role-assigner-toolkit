import { describe, expect, it } from "vitest";
import { dom, fit, isChoice, PAGE, START, step, stopOf, type Lists, type Open, type Screen, type ScreenEvent } from "../src/ui/screen";
import type { Side } from "../src/ui/rules";

// Every order of events on a small screen: "e" is Everyone, "a" and "b" are roles, "x" and "y" are teams, "z" is a user.

const ALL: Lists = {
    isBlank: false,
    what: ["e", "a", "b"],
    tabs: [
        { id: "teams", items: ["x", "y"], groups: ["g"] },
        { id: "users", items: ["z"], groups: [] },
    ],
    kinds: [],
    states: ["changed"],
    scopes: ["scope-what-unit"],
    canCopy: true,
    hasChanges: true,
    // Only "x" has a tick, for role "a".
    hasParts: (id, side, picked) => (side === "what" ? id === "x" && picked.includes("a") : id === "a" && picked.includes("x")),
    isApart: (left, right) => left === "e" || right === "e",
};
/** Read again: a role, a team and a business unit are gone. */
const LESS: Lists = { ...ALL, what: ["e", "b"], tabs: [{ id: "teams", items: ["y"], groups: [] }, ALL.tabs[1]] };
const NOTHING: Lists = { ...ALL, isBlank: true, what: [], tabs: ALL.tabs.map((tab) => ({ ...tab, items: [], groups: [] })) };
const WORLDS = [ALL, LESS, NOTHING];

const OPENS: Open[] = [
    { type: "finder", kind: "all" },
    { type: "finder", kind: "copy" },
    { type: "menu", from: "pick-state", kind: "state" },
    { type: "menu", from: "u-who-x", kind: "parts", item: "x" },
    { type: "menu", from: "u-what-a", kind: "parts", item: "a" },
];
const eventsFor = (lists: Lists): ScreenEvent[] => {
    const rows = [...ALL.what.map((id) => ["what", id] as const), ...["x", "y", "z"].map((id) => ["who", id] as const)];
    const shown = (side: Side) => (side === "what" ? lists.what : lists.tabs.flatMap((tab) => tab.items));
    return [
        ...rows.flatMap(([side, id]) => (["one", "more", "range"] as const).map((how): ScreenEvent => ({ type: "picked", side, id, how, shown: shown(side) }))),
        { type: "asked", side: "who", ids: ["z"] },
        { type: "asked", side: "what", ids: ["e", "a"] },
        { type: "asked", side: "what", ids: ["b"], tab: "users" },
        { type: "restarted" },
        ...["teams", "users"].map((tab): ScreenEvent => ({ type: "switched", tab })),
        ...["", "g"].map((value): ScreenEvent => ({ type: "filtered", by: "group", value })),
        ...["", "changed"].map((value): ScreenEvent => ({ type: "filtered", by: "state", value })),
        { type: "searched", side: "who", text: "s" },
        { type: "cleared", side: "who" },
        { type: "sorted", side: "who", header: "People" },
        { type: "sorted", side: "what", header: "Business unit" },
        ...OPENS.map((open): ScreenEvent => ({ type: "opened", open })),
        { type: "closed" },
    ];
};
const keyOf = ({ side, picked, anchor, tab, find, group, state, sort, open }: Screen) => [side, [...picked].sort().join(), anchor, tab, find.who, group, state, sort.what.header, sort.what.isDown, sort.who.header, sort.who.isDown, open && `${open.kind} ${"item" in open ? open.item : ""}`].join("|");

/** Every state that can be reached, and every step between them. The lists can change before each step. */
function explore() {
    const seen = new Map<string, Screen>([[keyOf(START), START]]);
    const steps: { from: Screen; event: ScreenEvent; to: Screen; lists: Lists }[] = [];
    for (const from of seen.values())
        for (const lists of WORLDS)
            for (const event of eventsFor(lists)) {
                const to = step(from, event, lists);
                steps.push({ from: fit(from, lists), event, to, lists });
                if (!seen.has(keyOf(to))) seen.set(keyOf(to), to);
            }
    return { states: [...seen.values()], steps };
}

/** Counts instead of one expect for each: there are hundreds of thousands. */
const none = <T,>(all: readonly T[], isBroken: (one: T) => boolean) => expect(all.find(isBroken)).toBeUndefined();

describe("the screen, in every order of events", () => {
    const { states, steps } = explore();
    const looks = states.flatMap((screen) => WORLDS.map((lists) => ({ screen: fit(screen, lists), lists })));

    it("reaches both sides, several rows, every filter and everything that opens", () => {
        expect(states.length).toBeGreaterThan(500);
        for (const isThere of [(one: Screen) => one.side === "what" && one.picked.length === 2, (one: Screen) => one.side === "who" && one.tab === "users", (one: Screen) => one.group && one.state && one.find.who, ...OPENS.map(({ kind }) => (one: Screen) => one.open?.kind === kind)])
            expect(states.some(isThere)).toBe(true);
    });

    it("has a side exactly if something is picked, and all of that is in the list", () => {
        none(looks, ({ screen: { side, picked, tab }, lists }) => {
            const ids = side === "who" ? lists.tabs.find((one) => one.id === tab)!.items : lists.what;
            return Boolean(side) !== picked.length > 0 || new Set(picked).size !== picked.length || !picked.every((id) => ids.includes(id));
        });
    });

    it("never picks two that take each other's place", () => {
        none(looks, ({ screen: { side, picked } }) => side === "what" && picked.includes("e") && picked.length > 1);
    });

    it("only filters by what can be seen and taken back", () => {
        none(looks, ({ screen: { side, tab, group, state }, lists }) => (group !== "" && !lists.tabs.find((one) => one.id === tab)!.groups.includes(group)) || (state !== "" && side !== "what"));
    });

    it("has nothing open that isn't there", () => {
        none(looks, ({ screen: { side, picked, open }, lists }) =>
            Boolean(open) && (lists.isBlank || (open!.kind === "copy" && side !== "who") || (open!.kind === "state" && side !== "what") || (open!.kind === "parts" && !(side && lists.hasParts((open as { item: string }).item, side, picked)))),
        );
    });

    it("picks exactly what was clicked, and only a click, a turn or another tab does that", () => {
        none(steps, ({ from, event, to, lists }) => {
            const now = to.picked.join();
            if (event.type === "picked") {
                const isThere = event.side === "what" ? lists.what.includes(event.id) : lists.tabs.find((one) => one.id === from.tab)!.items.includes(event.id);
                if (!isThere) return now !== from.picked.join();
                if (event.how === "one") return now !== event.id || to.side !== event.side;
                // Ctrl takes it out if it was in, and otherwise it is in. Shift always has it in.
                const was = from.side === event.side && from.picked.includes(event.id);
                return to.picked.includes(event.id) === (event.how === "more" && was);
            }
            if (event.type === "restarted") return now !== "";
            return event.type !== "asked" && event.type !== "switched" && (now !== from.picked.join() || to.side !== from.side);
        });
    });

    it("hides nothing that was asked for", () => {
        none(steps, ({ event, to, lists }) => event.type === "asked" && event.side === "who" && lists === ALL && (to.picked[0] !== "z" || to.tab !== "users" || Boolean(to.find.who || to.group || to.state)));
        none(steps, ({ event, to, lists }) => event.type === "asked" && event.tab !== undefined && lists === ALL && to.tab !== event.tab);
    });

    it("starts sorted by name when a list turns from one to pick from into one to tick, or back", () => {
        const isByName = ({ sort }: Screen, side: Side) => sort[side].header === "" && !sort[side].isDown;
        for (const side of ["what", "who"] as const) {
            none(steps, ({ from, to }) => isChoice(side, from.side) !== isChoice(side, to.side) && !isByName(to, side));
            // Picking a row must not shuffle the list that it was picked from.
            none(steps, ({ from, event, to }) => event.type !== "sorted" && from.tab === to.tab && isChoice(side, from.side) === isChoice(side, to.side) && from.sort[side] !== to.sort[side]);
        }
    });

    it("sorts only the list whose head was clicked, and a second click turns it around", () => {
        none(steps, ({ from, event, to }) => {
            if (event.type !== "sorted") return false;
            const [now, before] = [to.sort[event.side], from.sort[event.side]];
            const rest = event.side === "what" ? "who" : "what";
            return to.sort[rest] !== from.sort[rest] || now.header !== event.header || now.isDown !== (before.header === event.header && !before.isDown) || to.picked.join() !== from.picked.join();
        });
    });

    it("can always go back to the start", () => {
        none(states, (screen) => {
            const end = (["restarted", "closed"] as const).reduce<Screen>((now, type) => step(now, { type }, ALL), step(screen, { type: "cleared", side: "who" }, ALL));
            return Boolean(end.side || end.open || end.group || end.state || end.find.who);
        });
    });
});

describe("the rows that are drawn", () => {
    it("grow until the last one, however many there are", () => {
        for (const total of [0, 1, PAGE, PAGE + 1, 5 * PAGE + 7]) {
            let screen = START;
            for (let last = -1; screen.limit.who !== last; ) {
                last = screen.limit.who;
                screen = step(screen, { type: "grown", side: "who", total }, ALL);
            }
            expect(screen.limit.who).toBeGreaterThanOrEqual(total);
        }
    });

    it("start at any place that is asked for, and grow from there to both ends", () => {
        for (const total of [1, PAGE, PAGE + 1, 5 * PAGE + 7]) {
            for (const at of [0, 1, PAGE / 2, PAGE, total - 1]) {
                for (const fromTop of [false, true]) {
                    if (at >= total) continue;
                    let screen = step(START, { type: "reached", side: "what", at, fromTop }, ALL);
                    expect(screen.first.what <= at && at < screen.first.what + screen.limit.what).toBe(true);
                    if (fromTop) expect(screen.first.what).toBe(0);
                    for (let last: Screen | undefined; last !== screen; ) {
                        last = screen;
                        const end = screen.first.what + screen.limit.what;
                        screen = step(screen, { type: "grown", side: "what", total, isUp: true }, ALL);
                        // Nothing that is drawn moves or goes.
                        expect(screen.first.what + screen.limit.what).toBe(end);
                        screen = step(screen, { type: "grown", side: "what", total }, ALL);
                    }
                    expect(screen.first.what).toBe(0);
                    expect(screen.limit.what).toBeGreaterThanOrEqual(total);
                }
            }
        }
    });

    it("have exactly one stop for the Tab key, also if the last one is not drawn", () => {
        const ids = ["1", "2", "3"].map((id) => dom("who", id));
        for (const drawn of [ids, ids.slice(0, 2), ids.slice(0, 1)]) for (const active of [undefined, ...ids, "gone"]) for (const first of [undefined, ...ids]) expect(drawn).toContain(stopOf(drawn, active, first));
        expect(stopOf(ids, ids[2], ids[1])).toBe(ids[2]);
        expect(stopOf(ids, undefined, ids[1])).toBe(ids[1]);
    });
});
