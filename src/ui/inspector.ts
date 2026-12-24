import { parseTakeOver, type TakeOver } from "../domain/takeOver";
import type { Target } from "../domain/types";

export const INSPECTOR = "@martintoelk/user-team-role-inspector";
const INSPECTOR_NAME = "Modernized BU Security Role Inspector";

/**
 * Opens a team or user in the Role Inspector. Only settles when the Inspector is closed, so don't block on it.
 * Returns the roles if the user chose there to give them to others.
 */
export async function openInInspector(target: Target): Promise<TakeOver | undefined> {
    const invocation = window.toolboxAPI.invocation as typeof window.toolboxAPI.invocation | undefined;
    if (typeof invocation?.launchTool !== "function") throw new Error(`This version of ToolBox can't open another tool. Update ToolBox, or open ${INSPECTOR_NAME} yourself.`);
    try {
        // takesRoles: an Inspector may answer. noReturn only hides the "Return to" banner, the answer still arrives.
        return parseTakeOver(await invocation.launchTool(INSPECTOR, { entity: target.type === "team" ? "team" : "systemuser", id: target.id, name: target.name, takesRoles: true }, { noReturn: true }));
    } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        if (/tool not found/i.test(message)) throw new Error(`ToolBox did not find ${INSPECTOR_NAME}. Install it from the marketplace. If it is installed, update ToolBox, or open it yourself.`);
        if (/already in progress/i.test(message)) throw new Error(`${INSPECTOR_NAME} is already open from this tool. Close its tab first, then try again.`);
        throw new Error(`Could not open ${INSPECTOR_NAME}: ${message}`);
    }
}
