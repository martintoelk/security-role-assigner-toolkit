import type { Words } from "./Mirror";
import { few, full, heads, listed, ON, people, plural, rowOf, tally, type Item, type Row, type Rows, type Rules } from "./rules";

// What a tick means in each add-on, and how it is said. Same file in every web tool: change it in the design, not here.

const NAMES = { countsOnly: true };
const had = (facts: readonly { on: number; item: Item }[]) => tally(facts.filter((fact) => fact.on).map((fact) => fact.item), NAMES);
/** Names keep their first letter. */
const unique = <T,>(items: T[]) => [...new Set(items)];

/* ---- Role Assigner: security roles for teams and users ---- */
export const assignerWords: Words = {
    start: { title: "Pick a role", text: "Then tick the teams and users that should have it. You can also start with one of them. Nothing is written before you review it." },
    near: (item, { side, picked }) => {
        const [first, ...rest] = picked.map((one) => (side === "what" ? one.from : one.group));
        const own = side === "what" ? item.group : item.from;
        return first === undefined || own === undefined || (side === "who" ? false : !picked[0].from) || rest.some((unit) => unit !== first) ? undefined : own === first ? first : "";
    },
    others: "other business units",
    loss: (changes) => {
        const loss = unique(changes.filter((change) => !change.isAdded).map((change) => change.who));
        return loss.length ? `${heads(loss)} can lose access` : undefined;
    },
    plus: { what: ["goes to", "go to"], who: ["gets", "get"] },
    less: { what: ["leaves", "leave"], who: ["loses", "lose"] },
    row: { what: { plus: "will get it", less: "will lose it", moved: "unit changes" }, who: { plus: "will get it", less: "will lose it", moved: "unit changes" } },
    groups: { what: (fact) => (fact.was ? "Has it" : "Does not have it"), who: (fact) => (fact.was ? "Assigned" : "Not assigned") },
    idle: ({ side, picked, facts }) => {
        const verb = picked.length > 1;
        if (side === "what") return `${verb ? "are" : "is"} with ${had(facts) || "nobody yet"}`;
        const count = facts.filter((fact) => fact.on).length;
        return count ? `${verb ? "have" : "has"} ${plural(count, verb ? "different role" : "role")}` : `${verb ? "have" : "has"} no roles yet`;
    },
    detail: ({ side, picked, changes }) => {
        const [gain, loss] = [true, false].map((isAdded) => unique(changes.filter((change) => change.isAdded === isAdded).map((change) => change.who)));
        const get = `${heads(gain)} ${people(gain) === 1 || (gain.length === 1 && gain[0].people === undefined) ? "gets" : "get"}`;
        if (loss.length) return { text: `${heads(loss)} can lose access.${gain.length ? ` ${get} a role.` : ""}` };
        if (changes.length) return { text: `${get} ${picked.length > 1 ? "a role" : side === "what" ? "it" : "more"}. Nobody loses anything.` };
        return { text: side === "what" ? "Tick who should have it, untick who should not." : "Tick a role to give it, untick it to take it away." };
    },
    nobody: "nobody",
    also: { who: "Other roles", what: "Others with it" },
    counts: { what: "Given to", who: "Roles" },
};

/* ---- Role Manager: who sees apps, forms, views and dashboards ---- */
export const EVERYONE = "Everyone";
/** Everyone and single roles exclude each other. Without any role left it is as open as it was before. */
export const managerRules: Rules = {
    tick: (row: Row, saved: Row, what, isOn) => {
        // To take away what isn't there must not touch anything else.
        if (!isOn && !row.has(what.id)) return row;
        if (what.id === EVERYONE) return isOn ? new Map([[EVERYONE, ON]]) : saved.has(EVERYONE) ? new Map() : saved;
        const next = new Map(row);
        if (isOn) {
            next.delete(EVERYONE);
            next.set(what.id, ON);
        } else next.delete(what.id);
        return next.size === 0 && saved.has(EVERYONE) ? saved : next;
    },
    // Nobody is shut out who was let in meanwhile, and nobody new is needed beside everyone.
    settle: (row) => (row.has(EVERYONE) ? new Map([[EVERYONE, ON]]) : row),
    count: () => 1,
    isApart: (left, right) => left.id === EVERYONE || right.id === EVERYONE,
};
const closing = (saved: Rows, draft: Rows, items: Item[]) => items.filter((item) => rowOf(saved, item.id).has(EVERYONE) && draft.has(item.id) && !draft.get(item.id)!.has(EVERYONE));
/** Those that would be left without any role. They have to be decided before the review. */
export const withoutRole = (draft: Rows, items: readonly Item[]) => items.filter((item) => draft.get(item.id)?.size === 0);
export const managerProblem = (draft: Rows, items: readonly Item[]) => {
    const [first] = withoutRole(draft, items);
    return first && `Choose at least one role for ${first.name}.`;
};
export const managerWords = (saved: Rows, draft: Rows, nameOf: (role: string) => string): Words => {
    const roles = (item: Item) => [...(draft.get(item.id) ?? rowOf(saved, item.id)).keys()];
    // With many roles only the difference says anything: "opens to Basic User".
    const saysDifference = (picked: readonly Item[]) => picked.some((item) => roles(item).length > 3 && !rowOf(saved, item.id).has(EVERYONE));
    return {
        start: { title: "Pick a role", text: "Then tick the apps, forms, views and dashboards it should see. You can also start with one of them. Nothing is written before you review it." },
        loss: (changes) => {
            const closed = closing(saved, draft, unique(changes.map((change) => change.who)));
            return closed.length ? `${tally(closed)} ${closed.length === 1 ? "closes" : "close"} for everybody else` : undefined;
        },
        plus: { what: ["is added to", "are added to"], who: ["opens to", "open to"] },
        less: { what: ["is removed from", "are removed from"], who: ["closes for", "close for"] },
        row: { what: { plus: "will be shown", less: "will be hidden" }, who: { plus: "will see it", less: "will no longer see it" } },
        groups: { what: () => "", who: (fact) => (fact.was ? "Can see it" : "Not chosen") },
        rowWord: (fact, { side, picked }) => {
            const isEveryone = (side === "what" ? picked[0].id : fact.item.id) === EVERYONE;
            if (isEveryone) return fact.plus ? { text: "opens to everyone" } : fact.less ? { text: "closes for everyone else", isLoss: true } : undefined;
            const isOpen = side === "what" && rowOf(saved, fact.item.id).has(EVERYONE);
            // Without a tick, but visible.
            return !isOpen ? undefined : fact.plus ? { text: "closes for everyone else", isLoss: true } : fact.on ? undefined : { text: ["open to everyone", fact.item.mark ?? fact.item.hint].filter(Boolean).join(", "), isLoss: Boolean(fact.item.mark) };
        },
        title: ({ side, picked, changes }, isShort) => {
            if (side === "what" || !changes.length || saysDifference(picked)) return undefined;
            const open = (item: Item) => {
                const row = roles(item);
                return row.includes(EVERYONE) ? "everyone" : row.length > (isShort ? 1 : 3) ? plural(row.length, "role") : listed(row.map(nameOf)) || "nobody";
            };
            const texts = new Set(picked.map(open));
            const [only] = texts;
            return (
                <>
                    {picked.length > 1 ? <span>{plural(picked.length, "entry")}</span> : <span>{picked[0].name}</span>}
                    <span>
                        {" "}
                        will be open {texts.size === 1 && only !== "everyone" && "only "}to <ins>{texts.size > 1 ? "different roles" : only}</ins>
                    </span>
                </>
            );
        },
        idle: ({ side, picked, facts }) => {
            if (side === "what") return `${picked[0].id === EVERYONE ? "can see" : picked.length > 1 ? "are chosen for" : "is chosen for"} ${had(facts) || "nothing yet"}`;
            if (picked.length > 1) return "are open to different roles";
            const roles = facts.filter((fact) => fact.on);
            return `is open to ${roles.some((fact) => fact.item.id === EVERYONE) ? "everyone" : roles.length > 2 ? plural(roles.length, "role") : listed(roles.map((fact) => full(fact.item))) || "nobody"}`;
        },
        detail: ({ side, picked, changes }) => {
            const closed = closing(saved, draft, unique(changes.map((change) => change.who)));
            if (closed.length) return { loss: `${tally(closed)} ${closed.length === 1 ? "closes" : "close"} for everybody else.`, text: `Today everyone can see ${closed.length === 1 ? "it" : "them"}.` };
            // The headline says for whom it is open then, but not who loses it.
            const gone = side === "who" && !saysDifference(picked) ? unique(changes.filter(({ who, isAdded }) => !isAdded && !draft.get(who.id)?.has(EVERYONE)).map((change) => change.whatId)) : [];
            if (gone.length) return { loss: `${few(gone.map(nameOf), 2)} will no longer see ${picked.length > 1 ? "some of them" : "it"}.`, text: "This does not protect the data." };
            const after = side === "who" && picked.length === 1 && changes.length ? draft.get(picked[0].id)?.size : 0;
            if (after && after > 3) return { text: `${plural(after, "role")} can see it then. This does not protect the data.` };
            return { text: "This decides what people see. It does not protect the data." };
        },
        nobody: "nothing",
        also: { who: "Shown to", what: "Also sees" },
        counts: { what: "Can see", who: "Open to" },
        holds: (item, row) => `${item.one}, ${row.has(EVERYONE) ? "everyone" : plural(row.size, "role")}`,
    };
};
/** The filters of the tree. All but "Has changes" look at what is saved, so that a tick never hides its own row. */
export const managerStates = (saved: Rows, draft: Rows): Record<string, (item: Item, picked: readonly Item[]) => boolean> => {
    const has = (item: Item, picked: readonly Item[]) => picked.some((role) => rowOf(saved, item.id).has(role.id));
    const isOpen = (item: Item) => rowOf(saved, item.id).has(EVERYONE);
    return {
        "Visible to this role": (item, picked) => isOpen(item) || has(item, picked),
        "Chosen for this role": has,
        "Open to everyone": isOpen,
        "Hidden from this role": (item, picked) => !isOpen(item) && !has(item, picked),
        "Has changes": (item) => draft.has(item.id),
    };
};

/* ---- Connection Mover: connections for flows and agents ---- */
/** A flow has exactly one connection for each connector. typeOf: the connector of a connection. */
export const moverRules = (typeOf: (connection: string) => string | undefined): Rules => ({
    tick: (row, saved, what, isOn) => {
        const isSame = (id: string) => typeOf(id) === typeOf(what.id);
        const before = [...saved.keys()].find(isSame);
        // It doesn't use this connector at all, or it would be left without a connection.
        if (!before || (!isOn && (before === what.id || !row.has(what.id)))) return row;
        const next = new Map([...row].filter(([id]) => !isSame(id)));
        return next.set(isOn ? what.id : before, ON);
    },
    // Starts from what it has now: it can have moved meanwhile, or no longer use the connector.
    settle: (_row, next, added) => added.reduce<Row>((row, id) => ([...next.keys()].some((has) => typeOf(has) === typeOf(id)) ? new Map([...row].filter(([has]) => typeOf(has) !== typeOf(id))).set(id, ON) : row), next),
    // One that moves away is the other half of one that moves here.
    count: (changes) => Math.max(...[true, false].map((isAdded) => changes.filter((change) => change.isAdded === isAdded).length)),
    isSwap: (left, right) => typeOf(left.id) === typeOf(right.id),
});
export const moverWords = (notAllowed: number): Words => ({
    start: { title: "Pick a connection", text: "Then tick the flows and agents that should use it. You can also start with one of them. Nothing is written before you review it." },
    plus: { what: ["takes over", "take over"], who: ["moves to", "move to"] },
    // Where it moves to says enough.
    less: { what: ["gives up", "give up"], who: ["", ""] },
    row: { what: { plus: "moves here", less: "moves away" }, who: { plus: "will be used", less: "no longer used" } },
    groups: { what: (fact) => (fact.was ? "Uses it" : "Uses another connection"), who: (fact) => fact.item.group ?? "" },
    idle: ({ side, picked, facts }) => {
        const verb = picked.length > 1;
        if (side === "what") return `${verb ? "are" : "is"} used by ${had(facts) || "nothing yet"}`;
        return `${verb ? "use" : "uses"} ${plural(facts.filter((fact) => fact.on).length, "connection")}`;
    },
    detail: ({ side }) => ({ text: `${side === "what" ? "Tick what should use it from now on." : "Tick the connection that should be used from now on."}${notAllowed ? ` ${plural(notAllowed, "flow")} still ${notAllowed === 1 ? "uses" : "use"} a connection that is not allowed.` : ""}` }),
    nobody: "not used",
    also: { who: "Uses now", what: "Used by" },
    counts: { what: "Used by", who: "Uses" },
});
