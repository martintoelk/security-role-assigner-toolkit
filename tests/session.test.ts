import { describe, expect, it } from "vitest";
import { EMPTY, isValid, mayStart, step, type JobKind } from "../src/domain/session";
import { isSwitch } from "../src/ui/useHost";

const KINDS: JobKind[] = ["load", "read", "write", "detail"];

describe("the rules", () => {
    const run = (...events: Parameters<typeof step>[1][]) => events.reduce(step, EMPTY);
    const LOADED = run({ type: "start", kind: "load" }, { type: "end", ticket: 1, done: true });

    it("starts nothing but a load without usable rows", () => {
        for (const session of [EMPTY, step(LOADED, { type: "switched" })]) expect(KINDS.filter((kind) => mayStart(session, kind))).toEqual(["load"]);
        expect(KINDS.filter((kind) => mayStart(LOADED, kind))).toEqual(KINDS);
    });

    it("lets only a detail be replaced", () => {
        for (const kind of KINDS) expect(mayStart(step(LOADED, { type: "start", kind }), "load")).toBe(kind === "detail");
    });

    it("keeps a job invalid after switching there and back", () => {
        for (const kind of KINDS) {
            const session = [{ type: "start", kind } as const, { type: "switched" } as const, { type: "switched" } as const].reduce(step, LOADED);
            expect(isValid(session, session.ticket)).toBe(false);
            expect(step(session, { type: "end", ticket: session.ticket, done: true }).phase).toBe("stale");
        }
    });

    it("lets go of a job after a switch, but never of a write", () => {
        for (const kind of KINDS) {
            const session = [{ type: "start", kind } as const, { type: "switched" } as const].reduce(step, LOADED);
            expect(mayStart(session, "load")).toBe(kind !== "write");
        }
    });

    it("drops what comes late from a job that a switch has ended", () => {
        const next = [{ type: "start", kind: "load" } as const, { type: "switched" } as const, { type: "start", kind: "load" } as const].reduce(step, LOADED);
        expect(step(next, { type: "end", ticket: next.ticket - 1, done: true })).toBe(next);
        expect(isValid(next, next.ticket - 1)).toBe(false);
    });

    it("lets only a load mark the rows as stale, and not itself", () => {
        for (const kind of KINDS) {
            const session = step(step(LOADED, { type: "start", kind }), { type: "outdated" });
            expect(session.phase).toBe(kind === "load" ? "stale" : "ready");
            expect(isValid(session, session.ticket)).toBe(true);
        }
        expect(step(step(EMPTY, { type: "start", kind: "load" }), { type: "outdated" }).phase).toBe("empty");
    });

    it("ignores the end of a replaced job", () => {
        const session = [{ type: "start", kind: "detail" } as const, { type: "start", kind: "detail" } as const].reduce(step, LOADED);
        expect(step(session, { type: "end", ticket: session.ticket - 1, done: true })).toBe(session);
    });
});

describe("host events", () => {
    it("tells a switch from the other uses of the same event", () => {
        const event = "connection:updated" as const;
        expect(isSwitch({ event, data: { id: "b" } })).toBe(true);
        expect(isSwitch({ event, data: { id: null } })).toBe(true);
        for (const data of [{ id: "b", isActive: true }, { id: "b", tokenRefreshed: true }, { id: "b", updates: {} }, { providerId: "p" }, null]) expect(isSwitch({ event, data })).toBe(false);
    });
});
