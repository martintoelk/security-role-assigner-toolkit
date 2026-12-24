import { describe, expect, it } from "vitest";
import { changesOf, countChanges, factOf, ON, rebase, rowOf, same, tick, toggle, wantedRow, withParts, type Fact, type Item, type Row, type Rows, type Rules } from "../src/ui/rules";
import { EVERYONE, managerProblem, managerRules, managerWords, moverRules } from "../src/ui/words";

// Every case of a small size. What holds for any size is proved in formal/proofs.py.

const item = (id: string, one = "role"): Item => ({ id, name: id, one });
const T = item("t", "team");
const U = item("u", "team");
const subsets = <X,>(all: readonly X[]): X[][] => all.reduce<X[][]>((sets, one) => [...sets, ...sets.map((set) => [...set, one])], [[]]);
const product = <X,>(...lists: X[][]): X[][] => lists.reduce<X[][]>((all, list) => all.flatMap((row) => list.map((one) => [...row, one])), [[]]);
const rows = (row: Row, id = "t"): Rows => new Map(row.size ? [[id, row]] : []);
const NONE: Rows = new Map();
const text = (row: Row) => [...row].map(([id, parts]) => `${id}${[...parts].sort().join("")}`).sort().join();
/** The first one that breaks the rule, so that a failure names it. */
const none = <X,>(all: Iterable<X>, isBroken: (one: X) => boolean) => {
    for (const one of all) if (isBroken(one)) expect(one, "breaks the rule").toBeUndefined();
};
const draftOf = (saved: Row, wanted: Row): Rows => (text(saved) === text(wanted) ? NONE : new Map([["t", wanted]]));

/** All rows of roles a and b, each from business unit 1, 2, both or not at all. */
const PARTS = subsets(["1", "2"]);
const UNITS: Row[] = product(PARTS, PARTS).map(([a, b]) => new Map([["a", a], ["b", b]].filter(([, parts]) => parts.length) as [string, string[]][]));
const TRIPLES = product<Row>(UNITS, UNITS, UNITS);

describe("roles with business units, every case", () => {
    const assigner: Rules = { fresh: () => ["1"] };
    const [A, B] = [item("a"), item("b")];
    const has = (row: Row, id: string, part: string) => row.get(id)?.includes(part) ?? false;

    it("carries over exactly what the user changed", () => {
        none(TRIPLES, ([saved, wanted, next]) => {
            const after = wantedRow(rows(next), rebase(rows(saved), draftOf(saved, wanted), rows(next)), "t");
            return ["a", "b"].some((id) => ["1", "2"].some((part) => has(after, id, part) !== (has(saved, id, part) !== has(wanted, id, part) ? has(wanted, id, part) : has(next, id, part)))) || [...after.values()].some((parts) => !parts.length || new Set(parts).size < parts.length);
        });
    });

    it("has a draft exactly if there is a change to review", () => {
        none(product<Row>(UNITS, UNITS), ([saved, wanted]) => {
            const draft = [...wanted].reduce<Rows>((all, [id, parts]) => withParts(rows(saved), all, T, id, parts), [...saved.keys()].reduce<Rows>((all, id) => withParts(rows(saved), all, T, id, []), NONE));
            const changes = changesOf(rows(saved), draft, [T]);
            return draft.size > 0 !== changes.length > 0 || changes.length > 0 !== (text(saved) !== text(wanted)) || new Set(changes.map(({ whatId, part }) => whatId + part)).size < changes.length;
        });
    });

    it("comes back with two ticks, and touches nothing else", () => {
        none(product<Row>(UNITS, UNITS), ([saved, wanted]) => {
            const draft = draftOf(saved, wanted);
            const once = tick(assigner, rows(saved), draft, T, A, !wanted.has("a"));
            const twice = tick(assigner, rows(saved), once, T, A, wanted.has("a"));
            const [first, second] = [once, twice].map((all) => wantedRow(rows(saved), all, "t"));
            const b = text(new Map([...wanted].filter(([id]) => id === "b")));
            // A unit that was chosen by hand is forgotten with the tick. Then it is as saved again.
            const isBack = wanted.has("a") ? text(new Map([["a", second.get("a")!]])) === text(new Map([["a", saved.get("a") ?? ["1"]]])) : !second.has("a");
            return first.has("a") === wanted.has("a") || !isBack || [first, second].some((row) => text(new Map([...row].filter(([id]) => id === "b"))) !== b);
        });
        expect(tick({ fresh: () => [] }, NONE, NONE, T, A, true).size).toBe(0);
    });

    it("never needs more than two clicks to have all ticks, or none, with several picked", () => {
        none(product<Row>(UNITS, UNITS), ([saved, wanted]) => {
            const picked = [A, B];
            let draft = draftOf(saved, wanted);
            const reached = new Set<number>();
            for (let click = 0; click < 4; click++) {
                const fact = factOf(rows(saved), draft, picked, "what", T);
                draft = toggle(assigner, rows(saved), draft, picked, "what", fact);
                const { on } = factOf(rows(saved), draft, picked, "what", T);
                // Only an emptied row gives less than all, and then exactly what was there.
                if (on > 0 && on < 2 && (fact.on > 0 || text(wantedRow(rows(saved), draft, "t")) !== text(saved))) return true;
                reached.add(on);
            }
            return !reached.has(2) || !reached.has(0);
        });
    });

    it("gives the same roles, from the own unit, and takes nothing that the list doesn't show", () => {
        const own: Rules = { fresh: (who) => [who.id === "t" ? "1" : "2"] };
        // Role b can't be seen.
        none(product<Row>(UNITS, UNITS), ([mine, model]) => {
            const saved = new Map([...rows(mine), ...rows(model, "u")]);
            const after = wantedRow(saved, same(own, saved, NONE, [T], U, [A]), "t");
            const wanted = !model.has("a") ? undefined : (mine.get("a") ?? (model.get("a")!.join() === "2" ? ["1"] : model.get("a")));
            return [...(after.get("a") ?? [])].sort().join() !== [...(wanted ?? [])].sort().join() || (after.get("b") ?? []).join() !== (mine.get("b") ?? []).join();
        });
    });
});

describe("everyone or single roles, every case", () => {
    const WHAT = [EVERYONE, "a", "b"].map((id) => item(id));
    const SOUND: Row[] = [[EVERYONE], ...subsets(["a", "b"])].map((ids) => new Map(ids.map((id) => [id, ON])));
    const isSound = (row: Row) => !row.has(EVERYONE) || row.size === 1;
    /** Every row that ticks can lead to, from each saved one. */
    const REACHED = SOUND.flatMap((saved) => {
        const seen = new Map([[text(saved), saved]]);
        for (const row of seen.values())
            for (const what of WHAT) for (const isOn of [true, false]) {
                const next = wantedRow(rows(saved), tick(managerRules, rows(saved), draftOf(saved, row), T, what, isOn), "t");
                seen.set(text(next), seen.get(text(next)) ?? next);
            }
        return [...seen.values()].map((row) => ({ saved, row }));
    });

    it("never has both, however often it is ticked or read again", () => {
        none(REACHED, ({ row }) => !isSound(row));
        none(REACHED.flatMap((one) => SOUND.map((next) => ({ ...one, next }))), ({ saved, row, next }) => !isSound(wantedRow(rows(next), rebase(rows(saved), draftOf(saved, row), rows(next), undefined, managerRules), "t")));
    });

    it("opens to everyone only by a tick on Everyone, or because it was open before", () => {
        none(REACHED, ({ saved, row }) =>
            WHAT.some((what) => [true, false].some((isOn) => {
                const next = wantedRow(rows(saved), tick(managerRules, rows(saved), draftOf(saved, row), T, what, isOn), "t");
                return next.has(EVERYONE) && !row.has(EVERYONE) && !(what.id === EVERYONE && isOn) && !saved.has(EVERYONE);
            })),
        );
    });

    it("changes nothing when something is taken that isn't there", () => {
        none(REACHED, ({ saved, row }) => WHAT.some((what) => !row.has(what.id) && text(wantedRow(rows(saved), tick(managerRules, rows(saved), draftOf(saved, row), T, what, false), "t")) !== text(row)));
    });

    it("is one change for each row, and can't be reviewed without any role", () => {
        none(REACHED, ({ saved, row }) => {
            const draft = draftOf(saved, row);
            return countChanges(managerRules, changesOf(rows(saved), draft, [T])) !== draft.size || Boolean(managerProblem(draft, [T])) !== (row.size === 0 && draft.size > 0);
        });
    });

    it("says in red whoever loses it", () => {
        none(REACHED, ({ saved, row }) => {
            const [all, draft] = [rows(saved), draftOf(saved, row)];
            const words = managerWords(all, draft, (id) => id);
            const facts = WHAT.map((what) => factOf(all, draft, [T], "who", what));
            const { loss = "" } = words.detail({ side: "who", picked: [T], facts, changes: changesOf(all, draft, [T]) });
            const gone = [...saved.keys()].filter((id) => !row.has(id) && !row.has(EVERYONE));
            return gone.some((id) => (id === EVERYONE ? !loss.includes("for everybody else") : !loss.includes(id))) || (gone.length === 0 && loss !== "");
        });
    });
});

describe("one connection for each connector, every case", () => {
    const rules = moverRules((id) => id[0]);
    const WHAT = ["x1", "x2", "x3", "y1", "y2"].map((id) => item(id, "connection"));
    const [X, Y] = [["x1", "x2", "x3"], ["y1", "y2"]];
    // With one connector or both.
    const SOUND: Row[] = [...product(X, Y), ...X.map((x) => [x])].map((ids) => new Map(ids.map((id) => [id, ON])));
    const kinds = (row: Row) => [...row.keys()].map((id) => id[0]).sort().join();
    const ofSame = (saved: Row) => SOUND.filter((row) => kinds(row) === kinds(saved));

    it("never leaves a flow with none or two, however often it is ticked or read again", () => {
        none(SOUND.flatMap((saved) => ofSame(saved).map((row) => ({ saved, row }))), ({ saved, row }) => WHAT.some((what) => [true, false].some((isOn) => kinds(wantedRow(rows(saved), tick(rules, rows(saved), draftOf(saved, row), T, what, isOn), "t")) !== kinds(saved))));
        none(SOUND.flatMap((saved) => ofSame(saved).flatMap((row) => SOUND.map((next) => ({ saved, row, next })))), ({ saved, row, next }) => {
            const after = wantedRow(rows(next), rebase(rows(saved), draftOf(saved, row), rows(next), undefined, rules), "t");
            // Where the user chose another one, it is that one. Where not, it is what was read.
            return kinds(after) !== kinds(next) || [...after.keys()].some((id) => { const [was, wanted, now] = [saved, row, next].map((all) => [...all.keys()].find((one) => one[0] === id[0])); return id !== (was !== wanted ? wanted : now); });
        });
    });

    it("counts each connector that moves once, from either end", () => {
        none(SOUND.flatMap((saved) => ofSame(saved).map((row) => ({ saved, row }))), ({ saved, row }) => {
            const changes = changesOf(rows(saved), draftOf(saved, row), [T]);
            const moved = [...row.keys()].filter((id) => !saved.has(id)).length;
            return countChanges(rules, changes) !== moved || changes.some((change) => countChanges(rules, [change]) !== 1);
        });
    });
});

describe("the facts of a row", () => {
    it("add up, and say that something changes exactly if it does", () => {
        const facts = product<Row>(UNITS, UNITS).map(([saved, wanted]): { saved: Row; wanted: Row; fact: Fact } => ({ saved, wanted, fact: factOf(rows(saved), draftOf(saved, wanted), [item("a"), item("b")], "what", T) }));
        none(facts, ({ saved, wanted, fact }) => fact.on - fact.plus + fact.less !== saved.size || fact.was !== saved.size > 0 || (fact.plus + fact.less > 0 || fact.isMoved) !== (text(saved) !== text(wanted)));
        expect(rowOf(NONE, "t").size).toBe(0);
    });
});

describe("both versions", () => {
    it("carry changes over alike: the same number stands in MirrorTests.cs", () => {
        // FNV-1a over every case, one line each.
        let hash = 0x811c9dc5;
        for (const [saved, wanted, next] of TRIPLES) for (const letter of `${text(wantedRow(rows(next), rebase(rows(saved), draftOf(saved, wanted), rows(next)), "t"))}\n`) hash = Math.imul(hash ^ letter.charCodeAt(0), 0x01000193) >>> 0;
        expect(hash.toString(16)).toBe("9bfede35");
    });
});
