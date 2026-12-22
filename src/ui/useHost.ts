import { useEffect, useState } from "react";

/** Follows the ToolBox light/dark setting. */
export function useTheme(): "light" | "dark" {
    const [theme, setTheme] = useState<"light" | "dark">("light");
    useEffect(() => {
        const read = () => void window.toolboxAPI.utils.getCurrentTheme().then(setTheme, () => undefined);
        const onEvent = (_event: unknown, payload: ToolBoxAPI.ToolBoxEventPayload) => {
            if (payload.event === "settings:updated") read();
        };
        read();
        window.toolboxAPI.events.on(onEvent);
        return () => window.toolboxAPI.events.off(onEvent);
    }, []);
    return theme;
}

export type Connection = Pick<ToolBoxAPI.Connection, "id" | "name" | "url" | "environment">;

export async function activeConnection(): Promise<Connection> {
    const connection = await window.toolboxAPI.connections.getActiveConnection();
    if (!connection) throw new Error("Connect this tool to a Dataverse environment first.");
    return connection;
}
