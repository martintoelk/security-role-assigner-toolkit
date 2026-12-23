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
    /** Like check, and also asks the host. Right before a write, and after a read. */
    verify: (expected: Connection | undefined) => Promise<void>;
    /** Ends the job. False if what it read must not be shown. */
    end: (done: boolean) => boolean;
    isValid: () => boolean;
    /** False once the job has ended or a newer one has replaced it: then it has nothing more to say, not even an error. */
    isCurrent: () => boolean;
}

/** The session machine, fed with the host's events. It lives outside of React state, because a job must see a switch at once and not on the next render. */
export function useSession(loaded: Connection | undefined) {
    const current = useRef<Session>(EMPTY);
    const [session, show] = useState<Session>(EMPTY);
    const send = (event: SessionEvent) => show((current.current = step(current.current, event)));

    useToolBoxEvent((payload) => {
        if (isSwitch(payload)) return send({ type: "switched" });
        if (!loaded || !payload.event.startsWith("connection:")) return;
        // Not about this tool for sure, so look: the connection can have been edited or deleted.
        const seen = loaded;
        void activeConnection().then(
            (connection) => isSame(connection, seen) || send({ type: "switched" }),
            () => send({ type: "switched" }),
        );
    });

    /** Undefined if something else is running, or the rows are not usable. */
    const start = (kind: JobKind): Job | undefined => {
        if (!mayStart(current.current, kind)) return undefined;
        send({ type: "start", kind });
        const { ticket } = current.current;
        const valid = () => isValid(current.current, ticket);
        const check = () => {
            if (!valid()) throw new Error(CHANGED);
        };
        return {
            check,
            isValid: valid,
            isCurrent: () => Boolean(current.current.job) && current.current.ticket === ticket,
            verify: async (expected) => {
                check();
                const same = expected && isSame(await activeConnection(), expected);
                if (!same && valid()) send({ type: "switched" });
                check();
            },
            end: (done) => {
                const usable = valid();
                send({ type: "end", ticket, done });
                return usable;
            },
        };
    };

    return { phase: session.phase, start };
}
