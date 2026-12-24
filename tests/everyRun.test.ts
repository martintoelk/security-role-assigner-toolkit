import { describe, expect, it } from "vitest";
import { applyOperations } from "../src/data/dataverse";
import { indexRoles, planChanges, toRows, withWritten } from "../src/domain/assignments";
import type { HeldRoles, SecurityRole, Target } from "../src/domain/types";
import type { Row, Rows } from "../src/ui/rules";

/**
 * Every change of one team between three copies of two roles, and for each of them every way it can go: each call is saved, is
 * refused, or loses its answer with or without having been saved, and the user can stop before each one.
 */
type Outcome = "saved" | "refused" | "lost, saved" | "lost, not saved";
const OTHERS: Outcome[] = ["refused", "lost, saved", "lost, not saved"];

const role = (id: string, rootRoleId: string, unit: string): SecurityRole => ({ id, rootRoleId, name: id, businessUnitId: unit, businessUnitName: unit });
const COPIES = [role("a-root", "a", "root"), role("a-sales", "a", "sales"), role("b-root", "b", "root")];
const TEAM: Target = { id: "t", name: "Team", type: "team", teamType: "Owner", isAgentTeam: false, isDisabled: false, businessUnitId: "root", businessUnitName: "root" };
const INDEX = indexRoles(COPIES, "modernized");
const SETS = Array.from({ length: 2 ** COPIES.length }, (_, bits) => new Set(COPIES.filter((_, at) => bits & (1 << at)).map(({ id }) => id)));
const heldBy = (roles: Set<string>): HeldRoles => new Map([[TEAM.id, new Set(roles)]]);
const rootsOf = (ids: Iterable<string>) => new Set([...ids].map((id) => INDEX.byId.get(id)!.rootRoleId));

async function run(before: Set<string>, wanted: Set<string>, script: Outcome[], stopAt: number) {
    const now = new Set(before);
    /** What the team has had at any moment. */
    const seen = [new Set(now)];
    let calls = 0;
    const answer = (change: () => void) => {
        const outcome = script[calls++] ?? "saved";
        if (outcome === "refused") throw new Error("Error: 0x80040220: Refused.");
        if (outcome !== "lost, not saved") change();
        seen.push(new Set(now));
        if (outcome !== "saved") throw new Error("Request failed: socket hang up");
    };
    Object.assign(globalThis, {
        window: {
            dataverseAPI: {
                associate: async (..._: unknown[]) => answer(() => now.add(_[4] as string)),
                disassociate: async (..._: unknown[]) => answer(() => now.delete(_[3] as string)),
                queryData: async () => ({ value: [...now].map((roleid) => ({ teamid: TEAM.id, roleid })) }),
            },
        },
    });
    const saved = toRows(heldBy(before), INDEX);
    const draft: Rows = new Map([[TEAM.id, toRows(heldBy(wanted), INDEX).get(TEAM.id) as Row]]);
    const { operations } = planChanges({ saved, draft, targets: [TEAM], held: heldBy(before), index: INDEX, mode: "modernized" });
    const stop = new AbortController();
    const log = await applyOperations(operations, { isValid: () => true, signal: stop.signal, checkBeforeWrite: async () => void (calls === stopAt && stop.abort()) });
    return { now, seen, calls, operations, log };
}

describe("a run, however it goes", () => {
    const runs: { name: string; before: Set<string>; wanted: Set<string>; isSmooth: boolean; result: Awaited<ReturnType<typeof run>> }[] = [];
    const explore = async (before: Set<string>, wanted: Set<string>, script: Outcome[], stopAt: number) => {
        const result = await run(before, wanted, script, stopAt);
        runs.push({ name: `${[...before]} to ${[...wanted]}: ${script}, stop at ${stopAt}`, before, wanted, isSmooth: !script.length && stopAt < 0, result });
        // Every call after the script was saved. From each of them on, it could have gone otherwise.
        for (let at = script.length; at < result.calls; at++) for (const other of OTHERS) await explore(before, wanted, [...script, ...Array<Outcome>(at - script.length).fill("saved"), other], stopAt);
    };
    const always = (rule: (one: (typeof runs)[number]) => boolean) => expect(runs.find((one) => !rule(one))?.name).toBeUndefined();

    it("is tried in every way", async () => {
        for (const before of SETS) for (const wanted of SETS) for (const stopAt of [-1, 0, 1, 2]) await explore(before, wanted, [], stopAt);
        expect(runs.length).toBeGreaterThan(2000);
    }, 60_000);

    it("ends with exactly what was wanted if nothing goes wrong", () => always(({ isSmooth, wanted, result: { now } }) => !isSmooth || (now.size === wanted.size && [...wanted].every((id) => now.has(id)))));

    it("never leaves somebody without a role that was to stay, at no moment", () =>
        always(({ before, wanted, result: { seen } }) => {
            const staying = [...rootsOf(before)].filter((root) => rootsOf(wanted).has(root));
            return seen.every((roles) => staying.every((root) => rootsOf(roles).has(root)));
        }));

    it("changes nothing that was not asked for", () => always(({ before, wanted, result: { now } }) => COPIES.every(({ id }) => [before.has(id), wanted.has(id)].includes(now.has(id)))));

    it("reports as done only what is saved, and never hides a change", () => {
        always(({ result: { log, now } }) => log.results.every(({ operation, error }) => error || now.has(operation.role.id) === (operation.action === "add")));
        always(({ before, result: { log, now } }) => COPIES.every(({ id }) => before.has(id) === now.has(id) || log.results.some(({ operation, error, isUnknown }) => operation.role.id === id && (!error || isUnknown))));
    });

    it("then shows what is saved, or keeps the change open", () =>
        always(({ before, wanted, result: { log, now } }) => {
            const shown = withWritten(heldBy(before), log.results.filter(({ error }) => !error).map(({ operation }) => operation)).get(TEAM.id)!;
            return COPIES.every(({ id }) => shown.has(id) === now.has(id) || shown.has(id) !== wanted.has(id));
        }));
});
