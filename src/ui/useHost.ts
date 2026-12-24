import { useEffect, useRef, useState } from "react";
import { EMPTY, isValid, mayStart, step, type JobKind, type Session, type SessionEvent } from "../domain/session";

export type Connection = Pick<ToolBoxAPI.Connection, "id" | "name" | "url" | "environment">;

export const CHANGED = "The connection has changed. Click Load / Refresh first.";

/** Why a job ended that the user has cancelled. Not a problem to report. */
export class Cancelled extends Error {}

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
    useEffect(() => {
        // On the root, because dialogs are outside of the app and need dark scrollbars too.
        document.documentElement.style.colorScheme = theme;
    }, [theme]);
    return theme;
}

export async function activeConnection(): Promise<Connection> {
    const connection = await window.toolboxAPI.connections.getActiveConnection();
    if (!connection) throw new Error("Connect this tool to a Dataverse environment first.");
    return connection;
}

/** For the empty lists after a switch, and for screen readers. */
export const changedTo = (connection?: Connection) => `The connection changed${connection ? ` to ${connection.name}` : ""}. Click Load / Refresh.`;

/**
 * The connection the tool has right now, to show it. Whether something may be written is a question
 * for job.verify, not for this. Asks again when the session's phase changes, because a job can find out
 * about a switch that no event told of.
 */
export function useConnection(phase: string): Connection | undefined {
    const [connection, setConnection] = useState<Connection>();
    const asked = useRef(0);
    const read = () => {
        const mine = ++asked.current;
        void activeConnection()
            .catch(() => undefined)
            .then((next) => mine === asked.current && setConnection(next));
    };
    useToolBoxEvent(({ event }) => event.startsWith("connection:") && read());
    useEffect(read, [phase]);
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
    /** Waits for the work, but not once a switch or the user has ended the job: the host may never answer. */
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
    /** The newest job. A load has no connection until it has asked. */
    const running = useRef<{ connection?: Connection; release: (cause: Error) => void }>();

    const send = (event: SessionEvent) => {
        const { job } = current.current;
        show((current.current = step(current.current, event)));
        if (event.type === "switched" && job && !current.current.job) running.current?.release(new Error(CHANGED));
    };

    useToolBoxEvent((payload) => {
        if (isSwitch(payload)) return send({ type: "switched" });
        if (!payload.event.startsWith("connection:")) return;
        // Not about this tool for sure, so look: the connection can have been edited or deleted.
        const compare = (connection?: Connection) => {
            // With what is there now, not when the event came: a load can have started, ended or been cancelled since.
            const { job } = current.current;
            const isOther = (used?: Connection) => Boolean(used && !(connection && isSame(connection, used)));
            if (job && isOther(running.current?.connection)) send({ type: "switched" });
            // The load itself may go on. It asks for its connection anyway.
            else if (isOther(rows.current)) send({ type: job?.kind === "load" ? "outdated" : "switched" });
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
        const released = new Promise<never>((_, reject) => (release = reject));
        released.catch(() => undefined);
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
                // Even if this load fails, the old rows must not look current.
                if (rows.current && !isSame(connection, rows.current)) send({ type: "outdated" });
                return (me.connection = connection);
            },
            verify: async () => {
                check();
                const same = me.connection && isSame(await activeConnection(), me.connection);
                if (!same && valid()) send({ type: "switched" });
                check();
            },
            until: (work) => Promise.race([work, released]),
            end: (done) => {
                if (kind === "load" && done && valid()) rows.current = me.connection;
                ended = true;
                send({ type: "end", ticket, done });
            },
        };
    };

    /** Ends a load or read at once. A write can't be taken back, so it has to be waited for. */
    const cancel = () => {
        const { job, ticket } = current.current;
        if (!job || job.kind === "write") return;
        running.current?.release(new Cancelled());
        send({ type: "end", ticket, done: false });
    };

    const { phase, job } = session;
    return { phase, start, cancel, canCancel: Boolean(job) && job?.kind !== "write", /** A write is on its way, and the connection was switched since. */ isSwitchedWrite: job?.kind === "write" && !job.valid };
}

const PATIENCE_MS = 30_000;

/**
 * What to say while a write is running and its answer takes long. ToolBox sets no time limit on a
 * request, and a write that is on its way can't be taken back, so the user has to know what to do.
 */
export function useWaitingText({ isWriting, isSwitched, isStopping, progress }: { isWriting: boolean; isSwitched: boolean; isStopping: boolean; progress: unknown }): string {
    const [isSlow, setSlow] = useState(false);
    useEffect(() => {
        setSlow(false);
        if (!isWriting) return;
        const timer = setTimeout(() => setSlow(true), PATIENCE_MS);
        return () => clearTimeout(timer);
    }, [isWriting, progress]);
    if (!isWriting) return "";
    if (isSwitched) return "The connection was switched while a change was being sent. Waiting for its answer. If none comes, close this tool and check both environments.";
    return isStopping || isSlow ? "Waiting for the answer to a change that was already sent. If none comes, close this tool and check in the environment whether it was saved." : "";
}
