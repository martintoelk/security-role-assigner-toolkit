import { describe, expect, it } from "vitest";
import { NOTHING, step, type Sheet, type SheetEvent, type SheetRules } from "../src/domain/sheet";
import { ON, rebase, type Rows } from "../src/ui/rules";

interface Data {
    environment: string;
    roles: string;
}
type State = Sheet<Data, string>;

const rows = (roles: string): Rows => new Map([["team", new Map([...roles].map((id) => [id, ON]))]]);
const wanted = ({ draft }: State) => [...(draft.get("team")?.keys() ?? [])].sort().join("");
const RULES: SheetRules<Data> = {
    rowsOf: ({ roles }) => rows(roles),
    idsOf: () => ["team", "a", "b", "c"],
    isSame: (left, right) => left.environment === right.environment,
    rebase,
};
const after = (...events: SheetEvent<Data, string>[]) => events.reduce<State>((state, event) => step(RULES, state, event), NOTHING);
const LOADED = { type: "loaded", data: { environment: "Test", roles: "a" } } as const;
const EDITED = { type: "edited", draft: rows("ab") } as const;

describe("the sheet", () => {
    it("keeps the changes of the user when newer data arrives, and what others did", () => {
        expect(wanted(after(LOADED, EDITED, { type: "read", data: { environment: "Test", roles: "ac" } }))).toBe("abc");
        expect(after(LOADED, EDITED, { type: "read", data: { environment: "Test", roles: "ab" } }).draft.size).toBe(0);
    });

    it("starts without changes in another environment", () => {
        expect(after(LOADED, EDITED, { type: "loaded", data: { environment: "Production", roles: "a" } }).draft.size).toBe(0);
        const { data, draft } = after(LOADED, EDITED, { type: "switched" });
        expect([data, draft.size]).toEqual([undefined, 0]);
    });

    it("ignores an answer from another environment", () => {
        const state = after(LOADED, EDITED);
        expect(step(RULES, state, { type: "read", data: { environment: "Production", roles: "" } })).toBe(state);
    });

    it("changes nothing while a question is open", () => {
        const state = after(LOADED, EDITED, { type: "asked", question: "Save?" });
        expect(state.question).toBe("Save?");
        expect(step(RULES, state, { type: "edited", draft: rows("") })).toBe(state);
        expect(step(RULES, state, { type: "closed" }).question).toBeUndefined();
    });
});
