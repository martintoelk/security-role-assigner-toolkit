import { describe, expect, it } from "vitest";
import { parseTakeOver, rowsFor } from "../src/domain/takeOver";
import { indexRoles } from "../src/domain/assignments";
import type { SecurityRole } from "../src/domain/types";
import { guid } from "./fakeHost";

const sent = { entity: "systemuser", id: guid(1), roleIds: [guid(10), guid(11)], url: "https://a" };
const role = (n: number, root: number, name = "Support"): SecurityRole => ({ id: guid(n), name, rootRoleId: guid(root), businessUnitId: guid(90), businessUnitName: "Sales" });

describe("roles from the Role Inspector", () => {
    it("reads what it sends", () => {
        expect(parseTakeOver(sent)).toEqual({ type: "user", id: guid(1), roleIds: [guid(10), guid(11)], url: "https://a" });
        expect(parseTakeOver({ ...sent, entity: "team", id: `{${guid(1)}}`, roleIds: [guid(10), guid(10).toUpperCase(), 7, "x"] })).toMatchObject({ type: "team", id: guid(1), roleIds: [guid(10)] });
    });

    it("ignores anything else", () => {
        for (const other of [null, undefined, "x", {}, { ...sent, entity: "account" }, { ...sent, id: "x" }, { ...sent, id: "-".repeat(36) }, { ...sent, roleIds: "x" }, { ...sent, roleIds: [] }, { ...sent, roleIds: ["x"] }, { ...sent, url: undefined }]) expect(parseTakeOver(other)).toBeUndefined();
    });

    it("finds exactly the copies that were sent, and says how many it can't find", () => {
        const roles = [role(10, 10), role(11, 10), role(12, 12)];
        expect(rowsFor([guid(11), guid(77)], indexRoles(roles, "modernized"))).toEqual({ ids: [guid(11)], missing: 1 });
    });

    it("checks a role once with classic business units", () => {
        const roles = [role(10, 10), role(11, 10), role(12, 12)];
        expect(rowsFor([guid(11), guid(10)], indexRoles(roles, "classic"))).toEqual({ ids: [guid(10)], missing: 0 });
    });
});
