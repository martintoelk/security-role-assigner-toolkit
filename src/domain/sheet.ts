import type { Rows } from "../ui/rules";

/**
 * What is on screen: the data, the changes that are not written yet, and the question that is asked about them. A plain state
 * machine, so that every order of events can be tested (tests/sheet.test.ts). Same file in the Role Assigner and the Role Manager.
 *
 *   nothing --loaded--> data --edited--> data + draft --asked--> question --closed--> data + draft
 *
 * These hold after every event:
 * - Without data there is no draft and no question. A switch takes all three.
 * - The draft lies on the data that is shown. Whenever the data changes, only what the user wants to change is carried over.
 * - A row that is as saved is not in the draft, and every row of it is in the data.
 * - A question is about exactly this data and this draft. Whatever changes one of them also ends the question.
 * - What was read about another environment is dropped.
 */
export interface Sheet<Data, Question> {
    readonly data?: Data;
    readonly draft: Rows;
    readonly question?: Question;
}

export type SheetEvent<Data, Question> =
    /** A load ended well. The draft survives only if it is still about the same environment. */
    | { type: "loaded"; data: Data }
    /** Newer data of the environment on screen: read again, or known because it was just written. */
    | { type: "read"; data: Data }
    | { type: "edited"; draft: Rows }
    | { type: "asked"; question: Question }
    /** Answered or not wanted any more. */
    | { type: "closed" }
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
    const { data, draft, question } = sheet;
    const carry = (from: Data, to: Data, wanted: Rows) => {
        if (!wanted.size) return NONE;
        const ids = new Set(rules.idsOf(to));
        return rules.rebase(rules.rowsOf(from), wanted, rules.rowsOf(to), (id) => ids.has(id));
    };
    switch (event.type) {
        case "loaded":
            return { data: event.data, draft: data && rules.isSame(data, event.data) ? carry(data, event.data, draft) : NONE };
        case "read":
            return data && rules.isSame(data, event.data) ? { data: event.data, draft: carry(data, event.data, draft) } : sheet;
        case "edited":
            // The question covers the lists. A change behind it would be written without having been confirmed.
            return data && !question ? { data, draft: carry(data, data, event.draft) } : sheet;
        case "asked":
            return data ? { data, draft, question: event.question } : sheet;
        case "closed":
            return question ? { data, draft } : sheet;
        case "switched":
            return NOTHING;
    }
}
