import { describe, expect, it, vi } from "vitest";
import type { Target } from "../src/domain/types";
import { openInInspector } from "../src/ui/inspector";
import { FakeHost, guid } from "./fakeHost";

const team: Target = { id: guid(1), name: "Sales Team", businessUnitId: guid(9), businessUnitName: "Sales", type: "team", teamType: "Owner", isAgentTeam: false, isDisabled: false };

describe("openInInspector", () => {
    it("passes what the Role Inspector expects", async () => {
        const launchTool = vi.fn().mockResolvedValue(null);
        new FakeHost().install({ invocation: { launchTool } });
        await openInInspector(team);
        await openInInspector({ ...team, type: "user" });
        expect(launchTool).toHaveBeenNthCalledWith(1, "@martintoelk/user-team-role-inspector", { entity: "team", id: team.id, name: "Sales Team", takesRoles: true }, { noReturn: true });
        expect(launchTool.mock.calls[1][1].entity).toBe("systemuser");
    });

    it("explains an old host, a missing tool and an open one", async () => {
        const host = new FakeHost();
        host.install();
        await expect(openInInspector(team)).rejects.toThrow("Update ToolBox");
        host.install({ invocation: { launchTool: vi.fn().mockRejectedValue(new Error("Tool not found: @martintoelk/user-team-role-inspector")) } });
        await expect(openInInspector(team)).rejects.toThrow("did not find");
        host.install({ invocation: { launchTool: vi.fn().mockRejectedValue(new Error("A callee invocation is already in progress")) } });
        await expect(openInInspector(team)).rejects.toThrow("already open");
    });
});
