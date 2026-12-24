import { describe, expect, it } from "vitest";
import { changesOf, ON, rebase, tick, toggle, factOf, type Item, type Rows, type Rules } from "../src/ui/rules";
import { EVERYONE, managerRules, moverRules } from "../src/ui/words";

const item = (id: string, one = "team"): Item => ({ id, name: id, one });
const rows = (all: Record<string, Record<string, string[]>>): Rows => new Map(Object.entries(all).map(([id, row]) => [id, new Map(Object.entries(row))]));
const plain = (all: Rows) => Object.fromEntries([...all].map(([id, row]) => [id, Object.fromEntries(row)]));
const NONE: Rows = new Map();

describe("rebase", () => {
    const saved = rows({ t: { a: ["1"], b: ["1", "2"] } });
    it("keeps what somebody else has given or taken meanwhile", () => {
        const draft = rows({ t: { b: ["2", "3"], c: ["1"] } }); // a gone, b from 3 instead of 1, c new
        expect(plain(rebase(saved, draft, rows({ t: { a: ["1"], b: ["1", "2", "9"], x: ["1"] } })))).toEqual({ t: { b: ["2", "9", "3"], c: ["1"], x: ["1"] } });
    });
    it("drops what is saved by now, and what is no longer there", () => {
        const draft = rows({ t: { a: ["1"], b: ["1", "2"], c: ["1"] }, gone: { a: ["1"] } });
        expect(rebase(saved, draft, rows({ t: { a: ["1"], b: ["1", "2"], c: ["1"] } }), (id) => id !== "gone").size).toBe(0);
        expect(rebase(saved, draft, saved, (id) => id === "t" || id === "a").size).toBe(0);
    });
    it("never leaves what no tick could give", () => {
        const again = (rules: Rules, saved: string[], wanted: string[], next: string[]) => {
            const row = (ids: string[]): Rows => new Map([["f", new Map(ids.map((id) => [id, ON]))]]);
            return [...(rebase(row(saved), row(wanted), row(next), undefined, rules).get("f")?.keys() ?? ["as saved"])];
        };
        // Somebody has added a role, opened it to everyone, or closed it.
        expect(again(managerRules, ["a"], [EVERYONE], ["a", "b"])).toEqual([EVERYONE]);
        expect(again(managerRules, ["a"], ["a", "c"], [EVERYONE])).toEqual(["as saved"]);
        expect(again(managerRules, ["a"], ["c"], [EVERYONE])).toEqual(["as saved"]);
        expect(again(managerRules, [EVERYONE], ["a"], ["b"])).toEqual(["b", "a"]);
        expect(again(managerRules, [EVERYONE], [], ["b"])).toEqual(["as saved"]);
        // Somebody has moved the flow to another connection, to the same one, or away from the connector.
        const mover = moverRules((id) => id[0]);
        expect(again(mover, ["x1", "y1"], ["x2", "y1"], ["x3", "y2"])).toEqual(["y2", "x2"]);
        expect(again(mover, ["x1"], ["x2"], ["x2"])).toEqual(["as saved"]);
        expect(again(mover, ["x1", "y1"], ["x2", "y1"], ["y1"])).toEqual(["as saved"]);
    });
});

describe("ticks", () => {
    it("gives a role back from where it was", () => {
        const saved = rows({ t: { a: ["1", "2"] } });
        const off = tick({ fresh: () => ["9"] }, saved, NONE, item("t"), item("a"), false);
        expect(plain(off)).toEqual({ t: {} });
        expect(tick({ fresh: () => ["9"] }, saved, off, item("t"), item("a"), true).size).toBe(0);
    });
    it("brings a mixed row back on the third click", () => {
        const saved = rows({ t: { a: ["1"] } });
        const picked = [item("a", "role"), item("b", "role")];
        let draft = NONE;
        const click = () => (draft = toggle({}, saved, draft, picked, "what", factOf(saved, draft, picked, "what", item("t"))));
        expect(plain(click())).toEqual({ t: { a: ["1"], b: [""] } });
        expect(plain(click())).toEqual({ t: {} });
        expect(click().size).toBe(0);
    });
    it("lets everyone and single roles exclude each other, and goes back to everyone without any", () => {
        const saved: Rows = new Map([["f", new Map([[EVERYONE, ON]])]]);
        const one = tick(managerRules, saved, NONE, item("f"), item("a"), true);
        expect([...one.get("f")!.keys()]).toEqual(["a"]);
        expect(tick(managerRules, saved, one, item("f"), item("a"), false).size).toBe(0);
    });
    it("moves a flow within its connector, and never leaves it without a connection", () => {
        const rules = moverRules((id) => id[0]);
        const saved: Rows = new Map([["f", new Map([["a1", ON], ["b1", ON]])]]);
        const moved = tick(rules, saved, NONE, item("f"), item("a2"), true);
        expect([...moved.get("f")!.keys()].sort()).toEqual(["a2", "b1"]);
        expect(rules.count!(changesOf(saved, moved, [item("f")]))).toBe(1);
        expect(tick(rules, saved, moved, item("f"), item("a2"), false).size).toBe(0);
        expect(tick(rules, saved, NONE, item("f"), item("a1"), false).size).toBe(0);
        expect(tick(rules, saved, NONE, item("f"), item("c1"), true).size).toBe(0);
    });
});
