import { useEffect, useRef, useState } from "react";

export type Connection = Pick<ToolBoxAPI.Connection, "id" | "name" | "url" | "environment">;

/** Runs the callback for every ToolBox event until the component goes away. */
function useToolBoxEvent(callback: (event: ToolBoxAPI.ToolBoxEvent) => void) {
    const latest = useRef(callback);
    latest.current = callback;
    useEffect(() => {
        // "on" returns a function to unsubscribe, although its type says void. "off" does nothing.
        const stop = window.toolboxAPI.events.on((_event: unknown, payload: ToolBoxAPI.ToolBoxEventPayload) => latest.current(payload.event)) as unknown as (() => void) | undefined;
        return () => stop?.();
    }, []);
}

/** Follows the ToolBox light/dark setting, including "same as Windows". */
export function useTheme(): "light" | "dark" {
    const [theme, setTheme] = useState<"light" | "dark">("light");
    const read = () => void window.toolboxAPI.utils.getCurrentTheme().then(setTheme, () => undefined);
    useToolBoxEvent((event) => event === "settings:updated" && read());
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

/**
 * True once this tool's connection is no longer the one its data came from. The host also sends the
 * same events for other connections and for renewed sign-ins, so the event alone means nothing.
 */
export function useConnectionChanged(loaded: Connection | undefined): boolean {
    const [changed, setChanged] = useState(false);
    useEffect(() => setChanged(false), [loaded]);
    useToolBoxEvent((event) => {
        if (!loaded || !event.startsWith("connection:")) return;
        void activeConnection().then(
            (connection) => setChanged(!isSame(connection, loaded)),
            () => setChanged(true),
        );
    });
    return changed;
}

export const isSame = (left: Connection, right: Connection) => left.id === right.id && left.url === right.url;
