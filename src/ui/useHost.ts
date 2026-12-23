import { useEffect, useRef, useState } from "react";
import { EMPTY, isValid, mayStart, step, type JobKind, type Session, type SessionEvent } from "../domain/session";

export type Connection = Pick<ToolBoxAPI.Connection, "id" | "name" | "url" | "environment">;

export const CHANGED = "The connection has changed. Click Load / Refresh first.";

/** Runs the callback for every ToolBox event until the component goes away. */
function useToolBoxEvent(callback: (payload: ToolBoxAPI.ToolBoxEventPayload) => void) {
    const latest = useRef(callback);
    latest.current = callback;
    useEffect(() => {
        // "on" returns a function to unsubscribe, although its type says void. "off" does nothing.
        const stop = window.toolboxAPI.events.on((_event: unknown, payload: ToolBoxAPI.ToolBoxEventPayload) => latest.current(payload)) as unknown as (() => void) | undefined;
        return () => stop?.();
    }, []);
}

/** Follows the ToolBox light/dark setting, including "same as Windows". */
export function useTheme(): "light" | "dark" {
    const [theme, setTheme] = useState<"light" | "dark">("light");
    const read = () => void window.toolboxAPI.utils.getCurrentTheme().then(setTheme, () => undefined);
    useToolBoxEvent(({ event }) => event === "settings:updated" && read());
    useEffect(() => {
        read();
        const system = window.matchMedia("(prefers-color-scheme: dark)");
        system.addEventListener("change", read);
        return () => system.removeEventListener("change", read);
    }, []);
    return theme;
}

export async function activeConnection(): Promise<Connection> {
    const connection = await window.toolboxAPI.connections.getActiveConnection();
    if (!connection) throw new Error("Connect this tool to a Dataverse environment first.");
    return connection;
}

export const isSame = (left: Connection, right: Connection) => left.id === right.id && left.url === right.url;

/**
 * Whether an event says that THIS tool was given another connection. ToolBox 1.2.9 then sends
 * "connection:updated" with nothing but an id. The same event with more in it is about a renewed
 * sign-in, an edited connection or another tool, and says nothing by itself.
 */
export function isSwitch({ event, data }: Pick<ToolBoxAPI.ToolBoxEventPayload, "event" | "data">): boolean {
    return event === "connection:updated" && typeof data === "object" && data !== null && Object.keys(data).join() === "id";
}

/** One running job. */
export interface Job {
    /** Throws once the connection was switched, or a newer job took over. */
    check: () => void;
    /** For a load: the connection it reads from, and its rows belong to. */
    connect: () => Promise<Connection>;
    /** Like check, and also asks the host whether this is still the job's connection. Right before a write, and after a read. */
    verify: () => Promise<void>;
    /** Waits for the work, but not once a switch has ended the job: the host may never answer. */
    until: <T>(work: Promise<T>) => Promise<T>;
    /** Ends the job. */
    end: (done: boolean) => void;
    isValid: () => boolean;
    /** False once the job has ended or a newer one has replaced it: then it has nothing more to say, not even an error. */
    isCurrent: () => boolean;
}

/** The session machine, fed with the host's events. It lives outside of React state, because a job must see a switch at once and not on the next render. */
export function useSession() {
    const current = useRef<Session>(EMPTY);
    const [session, show] = useState<Session>(EMPTY);
    /** Connection of the rows on screen. */
    const rows = useRef<Connection>();
    const running = useRef<{ connection?: Connection; release: (cause: Error) => void }>();
    /** Connection of what counts right now: the running job, or else the rows. A load has none until it has asked. */
    const connectionInUse = () => (current.current.job ? running.current?.connection : rows.current);

    const send = (event: SessionEvent) => {
        const { job } = current.current;
        show((current.current = step(current.current, event)));
        if (event.type === "switched" && job && !current.current.job) running.current?.release(new Error(CHANGED));
    };

    useToolBoxEvent((payload) => {
        if (isSwitch(payload)) return send({ type: "switched" });
        const seen = connectionInUse();
        if (!seen || !payload.event.startsWith("connection:")) return;
        // Not about this tool for sure, so look: the connection can have been edited or deleted.
        const compare = (connection?: Connection) => {
            // By now a newer load can have moved on to another connection.
            if (connectionInUse() === seen && !(connection && isSame(connection, seen))) send({ type: "switched" });
        };
        void activeConnection().then(compare, () => compare());
    });

    /** Undefined if something else is running, or the rows are not usable. */
    const start = (kind: JobKind): Job | undefined => {
        if (!mayStart(current.current, kind)) return undefined;
        send({ type: "start", kind });
        const { ticket } = current.current;
        let ended = false;
        let release = (_cause: Error) => {};
        const switched = new Promise<never>((_, reject) => (release = reject));
        switched.catch(() => undefined);
        const me: NonNullable<typeof running.current> = { connection: kind === "load" ? undefined : rows.current, release };
        running.current = me;
        const valid = () => isValid(current.current, ticket);
        const check = () => {
            if (!valid()) throw new Error(CHANGED);
        };
        return {
            check,
            isValid: valid,
            isCurrent: () => !ended && current.current.ticket === ticket,
            connect: async () => {
                const connection = await activeConnection();
                check();
                return (me.connection = connection);
            },
            verify: async () => {
                check();
                const same = me.connection && isSame(await activeConnection(), me.connection);
                if (!same && valid()) send({ type: "switched" });
                check();
            },
            until: (work) => Promise.race([work, switched]),
            end: (done) => {
                if (kind === "load" && done && valid()) rows.current = me.connection;
                ended = true;
                send({ type: "end", ticket, done });
            },
        };
    };

    return { phase: session.phase, start, /** The connection was switched while a write was on its way, and its answer is still missing. */ isWaitingForWrite: session.job?.valid === false };
}

export const WAITING = "The connection was switched while a change was being sent. Waiting for its answer. If none comes, close this tool and check both environments.";
