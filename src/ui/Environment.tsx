import type { Connection } from "./useHost";

/** Where the tool is connected, for the toolbar. In words, because colour alone is not seen by everybody. */
export function Environment({ connection }: { connection?: Connection }) {
    return (
        <span className="environment" title={connection?.url}>
            Environment: <strong>{connection?.name ?? "not connected"}</strong>
            {connection?.environment === "Production" && <strong className="production-mark">Production</strong>}
        </span>
    );
}
