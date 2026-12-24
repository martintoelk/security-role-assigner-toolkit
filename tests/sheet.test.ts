import { describe, expect, it } from "vitest";
import { NOTHING, step, type Sheet, type SheetEvent, type SheetRules } from "../src/domain/sheet";
import type { Result } from "../src/ui/Result";
import { ON, rebase, type Rows } from "../src/ui/rules";

// Same file in the Role Assigner and the Role Manager.

/** What one environment holds: the roles of "x" as letters. gone: no longer in the lists. */
interface Data {
    environment: string;
    roles: string;
    gone: string;
}
/** A question remembers what it was asked about. */
interface Question {
    data?: Data;
    draft: Rows;
}
type State = Sheet<Data, Question>;
type Event = SheetEvent<Data, Question>;

const rows = (roles: string): Rows => new Map([["x", new Map([...roles].map((id) => [id, ON]))]]);
const text = (all: Rows) => [...all].map(([id, row]) => `${id}:${[...row.keys()].sort().join("")}`).join();
const RULES: SheetRules<Data> = {
    rowsOf: ({ roles }) => rows(roles),
    idsOf: ({ gone }) => ["x", "a", "b"].filter((id) => !gone.includes(id)),
    isSame: (left, right) => left.environment === right.environment,
    rebase,
};
const ALL_DATA: Data[] = [
    ...["1", "2"].flatMap((environment) => ["", "a", "b", "ab"].map((roles) => ({ environment, roles, gone: "" }))),
    { environment: "1", roles: "a", gone: "b" },
    { environment: "1", roles: "", gone: "x" },
];
/** A result remembers the environment in which it came. Without one, it was switched during the run. */
const resultOf = ({ data }: State, isOpen: boolean) => ({ isOpen, when: data?.environment ?? "" }) as Result;
const eventsFor = (state: State): Event[] => [
    ...ALL_DATA.flatMap((data): Event[] => [{ type: "loaded", data }, { type: "read", data }]),
    ...["", "a", "b", "ab"].map((roles): Event => ({ type: "edited", draft: rows(roles) })),
    { type: "asked", question: { data: state.data, draft: state.draft } },
    { type: "closed" },
    { type: "started" },
    ...[true, false].map((isOpen): Event => ({ type: "finished", result: resultOf(state, isOpen) })),
    { type: "resultOpened" },
    { type: "resultClosed" },
    { type: "switched" },
];
const keyOf = (state: State) => JSON.stringify([state.data, text(state.draft), Boolean(state.question), state.result, Boolean(state.isResultOld)]);

/** Every state that can be reached, and every step between them. */
function explore() {
    const seen = new Map<string, State>([[keyOf(NOTHING), NOTHING]]);
    const steps: { from: State; event: Event; to: State }[] = [];
    for (const from of seen.values())
        for (const event of eventsFor(from)) {
            const to = step(RULES, from, event);
            steps.push({ from, event, to });
            if (!seen.has(keyOf(to))) seen.set(keyOf(to), to);
        }
    return { states: [...seen.values()], steps };
}

describe("the sheet, in every order of events", () => {
    const { states, steps } = explore();

    it("reaches data, drafts and questions in both environments", () => {
        expect(states.length).toBeGreaterThan(50);
        for (const environment of ["1", "2"]) expect(states.some((state) => state.data?.environment === environment && state.draft.size && state.question)).toBe(true);
    });

    it("has no draft and no question without data", () => {
        for (const { data, draft, question } of states) if (!data) expect([draft.size, question]).toEqual([0, undefined]);
    });

    it("has only real changes in the draft, about what is there", () => {
        for (const { data, draft } of states)
            for (const [id, row] of draft) {
                const ids = new Set(RULES.idsOf(data!));
                expect(ids.has(id)).toBe(true);
                expect(text(new Map([[id, row]]))).not.toBe(text(RULES.rowsOf(data!)));
            }
    });

    it("asks only about what is on screen", () => {
        for (const { to } of steps) if (to.question) expect([to.question.data, text(to.question.draft)]).toEqual([to.data, text(to.draft)]);
    });

    it("changes a draft only by an edit, and never carries it to another environment", () => {
        for (const { from, event, to } of steps) {
            if (from.data && to.data && from.data.environment !== to.data.environment) expect([event.type, to.draft.size]).toEqual(["loaded", 0]);
            if (!to.draft.size || event.type === "edited") continue;
            const [before, wanted, now, after] = [RULES.rowsOf(from.data!), from.draft, RULES.rowsOf(to.data!), to.draft].map((all) => new Set(all.get("x")?.keys()));
            for (const id of ["a", "b"].filter((one) => !to.data!.gone.includes(one))) {
                // What the user changed is as they want it. Everything else is as it was read.
                const isChanged = from.draft.size > 0 && before.has(id) !== wanted.has(id);
                expect(after.has(id)).toBe(isChanged ? wanted.has(id) : now.has(id));
            }
        }
    });

    it("ignores what comes too late, and drops everything after a switch", () => {
        for (const { from, event, to } of steps) {
            if (event.type === "read" && from.data?.environment !== event.data.environment) expect(to).toBe(from);
            if (event.type === "switched") expect([to.data, to.draft.size, to.question]).toEqual([undefined, 0, undefined]);
            // Behind an open question nothing can be edited.
            if (event.type === "edited" && from.question) expect(to).toBe(from);
        }
    });

    it("takes an open result away only when the user closes it, or starts the next run", () => {
        for (const { from, event, to } of steps) if (from.result?.isOpen && !["resultClosed", "started", "finished"].includes(event.type)) expect(to.result).toEqual(from.result);
    });

    it("keeps a line only about the last run in the environment on screen, and only until the next load", () => {
        for (const { from, event, to } of steps) {
            if (!to.result || to.result.isOpen) continue;
            expect([to.isResultOld, to.result.when]).toEqual([false, to.data?.environment]);
            expect(event.type).not.toBe("loaded");
            if (from.result && event.type !== "finished") expect(from.isResultOld).toBe(false);
        }
        expect(states.some(({ result }) => result && !result.isOpen)).toBe(true);
        expect(states.some(({ result, isResultOld }) => result?.isOpen && isResultOld)).toBe(true);
    });

    it("always shows a result that comes after a switch", () => {
        for (const { from, event, to } of steps) if (event.type === "finished" && !from.data) expect(to.result?.isOpen).toBe(true);
    });
});
