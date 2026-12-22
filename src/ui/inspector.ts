import type { Target } from "../domain/types";

export const INSPECTOR = "@martintoelk/user-team-role-inspector";
const INSPECTOR_NAME = "Modernized BU Security Role Inspector";

/** Opens a team or user in the Role Inspector. Only settles when the Inspector is closed, so don't block on it. */
export async function openInInspector(target: Target): Promise<void> {
    const invocation = window.toolboxAPI.invocation as typeof window.toolboxAPI.invocation | undefined;
    if (typeof invocation?.launchTool !== "function") throw new Error(`This version of ToolBox can't open another tool. Update ToolBox, or open ${INSPECTOR_NAME} yourself.`);
    try {
        await invocation.launchTool(INSPECTOR, { entity: target.type === "team" ? "team" : "systemuser", id: target.id, name: target.name }, { noReturn: true });
    } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        if (/tool not found/i.test(message)) throw new Error(`${INSPECTOR_NAME} is not installed. Install it from the ToolBox marketplace, then try again.`);
        if (/already in progress/i.test(message)) throw new Error(`${INSPECTOR_NAME} is already open from this tool. Close its tab first, then try again.`);
        throw new Error(`Could not open ${INSPECTOR_NAME}: ${message}`);
    }
}
