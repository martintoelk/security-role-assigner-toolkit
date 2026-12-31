import type { Result } from "../ui/Result";
import type { Rows } from "../ui/rules";

export interface Sheet<Data, Question> {
    readonly data?: Data;
    readonly draft: Rows;
    readonly question?: Question;
    readonly result?: Result;
    readonly isResultOld?: boolean;
}

export type SheetEvent<Data, Question> =
    | { type: "loaded"; data: Data }
    | { type: "read"; data: Data }
    | { type: "edited"; draft: Rows }
    | { type: "asked"; question: Question }
    | { type: "closed" }
    | { type: "started" }
    | { type: "finished"; result: Result }
    | { type: "resultOpened" }
    | { type: "resultClosed" }
    | { type: "switched" };

export interface SheetRules<Data> {
    /** What Dataverse holds. */
    rowsOf: (data: Data) => Rows;
    /** Everything a draft may name: roles, and who or what can have them. */
    idsOf: (data: Data) => Iterable<string>;
    /** Whether changes planned on one still mean the same on the other. */
    isSame: (left: Data, right: Data) => boolean;
    /** The same changes on other rows. */
    rebase: (saved: Rows, draft: Rows, next: Rows, isThere: (id: string) => boolean) => Rows;
}

const NONE: Rows = new Map();
export const NOTHING: Sheet<never, never> = { draft: NONE };

export function step<Data, Question>(rules: SheetRules<Data>, sheet: Sheet<Data, Question>, event: SheetEvent<Data, Question>): Sheet<Data, Question> {
    const { data, draft, question, result, isResultOld } = sheet;
    const last = result && { result, isResultOld };
    const old = result?.isOpen ? { result, isResultOld: true } : undefined;
    const carry = (from: Data, to: Data, wanted: Rows) => {
        if (!wanted.size) return NONE;
        const ids = new Set(rules.idsOf(to));
        return rules.rebase(rules.rowsOf(from), wanted, rules.rowsOf(to), (id) => ids.has(id));
    };
    switch (event.type) {
        case "loaded":
            return { data: event.data, draft: data && rules.isSame(data, event.data) ? carry(data, event.data, draft) : NONE, ...old };
        case "read":
            return data && rules.isSame(data, event.data) ? { data: event.data, draft: carry(data, event.data, draft), ...last } : sheet;
        case "edited":
            return data && !question ? { data, draft: carry(data, data, event.draft), ...last } : sheet;
        case "asked":
            return data ? { data, draft, question: event.question, ...last } : sheet;
        case "closed":
            return question ? { data, draft, ...last } : sheet;
        case "started":
            return { data, draft };
        case "finished":
            return { ...sheet, result: data ? event.result : { ...event.result, isOpen: true }, isResultOld: !data };
        case "resultOpened":
            return result ? { ...sheet, result: { ...result, isOpen: true } } : sheet;
        case "resultClosed":
            return result && !isResultOld ? { ...sheet, result: { ...result, isOpen: false } } : { data, draft, question };
        case "switched":
            return { ...NOTHING, ...old };
    }
}
