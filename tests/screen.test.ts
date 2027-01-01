import { describe, expect, it } from "vitest";
import { dom, PAGE, START, step, stopOf, type Lists, type Screen, type ScreenEvent } from "../src/ui/screen";

const LISTS: Lists = {
    isBlank: false,
    what: ["a", "b"],
    tabs: [{ id: "teams", items: ["x", "y"], groups: ["g"] }, { id: "users", items: ["z"], groups: [] }],
    kinds: [],
    states: ["changed"],
    scopes: [],
    canCopy: true,
    hasChanges: true,
    hasParts: () => false,
    isApart: () => false,
};

describe("the screen", () => {
    const after = (...events: ScreenEvent[]) => events.reduce((screen, event) => step(screen, event, LISTS), START);
    const pick = (id: string, how: "one" | "more"): ScreenEvent => ({ type: "picked", side: "what", id, how, shown: LISTS.what });

    it("picks one row, adds another, and lets go of all", () => {
        expect(after(pick("a", "one"))).toMatchObject({ side: "what", picked: ["a"] });
        expect([...after(pick("a", "one"), pick("b", "more")).picked].sort()).toEqual(["a", "b"]);
        expect(after(pick("a", "one"), { type: "restarted" })).toMatchObject({ side: undefined, picked: [] });
    });

    it("shows a record that was asked for on its tab, without a search that hides it", () => {
        const screen = after({ type: "searched", side: "who", text: "s" }, { type: "asked", side: "who", ids: ["z"] });
        expect(screen).toMatchObject({ side: "who", tab: "users", picked: ["z"], group: "", state: "" });
        expect(screen.find.who).toBe("");
    });

    it("turns the order around with a second click on the same head", () => {
        const click: ScreenEvent = { type: "sorted", side: "who", header: "People" };
        expect(after(click).sort.who).toMatchObject({ header: "People", isDown: false });
        expect(after(click, click).sort.who).toMatchObject({ header: "People", isDown: true });
    });
});

describe("the rows that are drawn", () => {
    it("grow until the last one, however many there are", () => {
        for (const total of [0, 1, PAGE, PAGE + 1, 5 * PAGE + 7]) {
            let screen = START;
            for (let last = -1; screen.limit.who !== last; ) {
                last = screen.limit.who;
                screen = step(screen, { type: "grown", side: "who", total }, LISTS);
            }
            expect(screen.limit.who).toBeGreaterThanOrEqual(total);
        }
    });

    it("start at any place that is asked for, and grow from there to both ends", () => {
        for (const total of [1, PAGE, PAGE + 1, 5 * PAGE + 7]) {
            for (const at of [0, 1, PAGE / 2, PAGE, total - 1]) {
                for (const fromTop of [false, true]) {
                    if (at >= total) continue;
                    let screen = step(START, { type: "reached", side: "what", at, fromTop }, LISTS);
                    expect(screen.first.what <= at && at < screen.first.what + screen.limit.what).toBe(true);
                    if (fromTop) expect(screen.first.what).toBe(0);
                    for (let last: Screen | undefined; last !== screen; ) {
                        last = screen;
                        const end = screen.first.what + screen.limit.what;
                        screen = step(screen, { type: "grown", side: "what", total, isUp: true }, LISTS);
                        expect(screen.first.what + screen.limit.what).toBe(end);
                        screen = step(screen, { type: "grown", side: "what", total }, LISTS);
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
