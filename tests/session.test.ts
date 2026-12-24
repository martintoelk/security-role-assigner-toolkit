import { describe, expect, it } from "vitest";
import { EMPTY, isValid, mayStart, step, type JobKind, type Session } from "../src/domain/session";
import { isSwitch } from "../src/ui/useHost";

/**
 * The machine together with a host whose connection can change at any time. Every reachable order of
 * events is tried, up to the limits below. The host answers a request with the connection it has when
 * it handles it, and events and answers arrive in the order they were sent, as in ToolBox 1.2.9.
 */
interface World {
    session: Session;
    host: "A" | "B";
    switches: number;
    wire: ("event" | { ticket: number; env: string; write: boolean })[];
    /** On their way to the host. It may take any time, or never handle them. */
    requests: { ticket: number; write: boolean }[];
    /** Environments that the running job has read from. */
    read: string[];
    /** Environment of the rows on screen. */
    rows?: string;
    writes: number;
    strays: number;
    reported: number;
}

const KINDS: JobKind[] = ["load", "read", "write", "detail"];
const MAX_SWITCHES = 3;
const MAX_JOBS = 3;
const MAX_WRITES = 2;

function* next(world: World): Generator<World> {
    const { session, host, wire, requests } = world;
    if (world.switches < MAX_SWITCHES) yield { ...world, host: host === "A" ? "B" : "A", switches: world.switches + 1, wire: [...wire, "event"] };
    for (const request of requests) {
        const stray = request.write && host !== world.rows;
        yield { ...world, requests: requests.filter((other) => other !== request), wire: [...wire, { ...request, env: host }], strays: world.strays + Number(stray) };
    }
    if (wire.length > 0) {
        const [message, ...rest] = wire;
        if (message === "event") yield { ...world, wire: rest, session: step(session, { type: "switched" }) };
        else if (message.ticket !== session.ticket || !session.job) yield { ...world, wire: rest };
        else yield { ...world, wire: rest, session: session.job.kind === "load" && isValid(session, message.ticket) && message.env !== world.rows ? step(session, { type: "outdated" }) : session, read: [...new Set([...world.read, message.env])], reported: world.reported + Number(message.write && !isValid(session, message.ticket)) };
    }
    // The user cancels, whatever is still on its way.
    if (session.job && session.job.kind !== "write") yield { ...world, session: step(session, { type: "end", ticket: session.ticket, done: false }), read: [] };
    if (session.ticket < MAX_JOBS)
        for (const kind of KINDS) if (mayStart(session, kind)) yield { ...world, session: step(session, { type: "start", kind }), read: [] };
    const isOwn = (message: World["wire"][number]) => message !== "event" && message.ticket === session.ticket;
    if (session.job && !requests.some(isOwn) && !wire.some(isOwn)) {
        const { ticket, job } = session;
        if (world.read.length < 2) yield { ...world, requests: [...requests, { ticket, write: false }] };
        if (job.kind === "write" && isValid(session, ticket) && world.writes < MAX_WRITES) yield { ...world, requests: [...requests, { ticket, write: true }], writes: world.writes + 1 };
        const show = job.kind === "load" && isValid(session, ticket) && world.read.length > 0;
        yield { ...world, session: step(session, { type: "end", ticket, done: show }), rows: show ? world.read.join() : world.rows, read: [] };
        yield { ...world, session: step(session, { type: "end", ticket, done: false }), read: [] };
    }
}

function explore(check: (world: World) => void): number {
    const seen = new Set<string>();
    const todo: World[] = [{ session: EMPTY, host: "A", switches: 0, wire: [], requests: [], read: [], writes: 0, strays: 0, reported: 0 }];
    while (todo.length > 0) {
        const world = todo.pop()!;
        const key = JSON.stringify(world);
        if (seen.has(key)) continue;
        seen.add(key);
        check(world);
        todo.push(...next(world));
    }
    return seen.size;
}

describe("every reachable order of events", () => {
    it("never mixes environments, never lets two jobs collide, and notices a stray write", () => {
        const phases = new Set<string>();
        let strays = 0;
        const count = explore((world) => {
            const { session, rows, wire, host, requests } = world;
            phases.add(session.phase);
            strays = Math.max(strays, world.strays);
            // Rows are from one environment. (Not "A,B".)
            if (rows) expect(rows).toHaveLength(1);
            // Usable rows are from the host's connection, unless the news is still on its way.
            if (session.phase === "ready" && !wire.includes("event")) expect(rows).toBe(host);
            if (session.job?.valid && session.job.kind !== "load") expect(session.phase).toBe("ready");
            expect(world.strays).toBeLessThanOrEqual(1);
            // Once its answer is there, a stray write has been noticed.
            if (world.strays && ![...requests, ...wire].some((message) => message !== "event" && message.write)) expect(world.reported).toBe(1);
            // While a write is on its way nothing else runs. Nothing but a write can lock the tool after a switch.
            if (requests.some((request) => request.write)) expect(session.job?.kind).toBe("write");
            if (session.phase === "stale" && session.job?.kind !== "write" && !session.job?.valid) expect(mayStart(session, "load")).toBe(true);
        });
        expect(phases).toEqual(new Set(["empty", "ready", "stale"]));
        // The host can't pin a write to a connection, so this one stays possible.
        expect(strays).toBe(1);
        expect(count).toBeGreaterThan(1000);
    });
});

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
