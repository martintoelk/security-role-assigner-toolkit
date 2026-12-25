// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { businessUnit, FakeHost, guid } from "./fakeHost";

type Method = keyof FakeHost["api"];
type Call = (...args: string[]) => Promise<unknown>;

let active: string;
let environments: Record<string, FakeHost>;
let listeners: ((event: unknown, payload: unknown) => void)[];
let root: Root;
/** What the tool put on the clipboard. */
let copied: string;
/** Either what a stopped job says, or the lists after a switch. */
const CHANGED = /The connection (has )?changed/;
/** Where the user saves a file, and what happens meanwhile. */
let saveFile: () => string | undefined;

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
/** What ToolBox does when the user picks another connection for the tool. */
const switchTo = (id: string) => {
    active = id;
    listeners.forEach((listener) => listener({}, { event: "connection:updated", data: { id } }));
};
const replace = (method: Method, make: (real: Call) => Call) => {
    const api = window.dataverseAPI as unknown as Record<Method, Call>;
    api[method] = make(api[method]);
};
const press = async (scope: string, text: string) => {
    const element = [...document.querySelectorAll<HTMLElement>(scope)].find((candidate) => candidate.textContent?.includes(text));
    if (!element) throw new Error(`Nothing to click: ${text}`);
    await act(async () => element.click());
    await settle();
};
const click = (text: string) => press("button, [role=option]", text);
const dialog = () => document.querySelector("dialog:not(.busy)");
const page = () => document.body.textContent ?? "";
const askToAssign = async () => {
    await click("Load / Refresh");
    await click("Salesperson");
    await click("First team of a");
    await click("Second team of a");
    await click("Review 2 changes");
};

beforeEach(async () => {
    active = "a";
    copied = "";
    listeners = [];
    saveFile = () => "roles.json";
    environments = Object.fromEntries(
        ["a", "b"].map((id) => {
            const host = new FakeHost();
            host.sets.teams = ["First", "Second"].map((name, index) => ({ teamid: guid(index + 1), name: `${name} team of ${id}`, teamtype: 0, ...businessUnit(90, "Sales") }));
            host.sets.roles = [{ roleid: guid(10), name: "Salesperson", ...businessUnit(90, "Sales") }];
            return [id, host];
        }),
    );
    const call = (method: Method) => (...args: string[]) => (environments[active].api[method] as Call)(...args);
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, ResizeObserver: class { observe() {} disconnect() {} } });
    Object.assign(window, {
        matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }),
        dataverseAPI: { queryData: call("queryData"), associate: call("associate"), disassociate: call("disassociate") },
        toolboxAPI: {
            connections: { getActiveConnection: async () => ({ id: active, name: `Env ${active}`, url: `https://${active}`, environment: "Dev" }) },
            events: { on: (listener: (typeof listeners)[number]) => (listeners.push(listener), () => (listeners = listeners.filter((other) => other !== listener))) },
            fileSystem: { saveFile: async () => saveFile() },
            utils: { getCurrentTheme: async () => "light", copyToClipboard: async (text: string) => void (copied = text) },
        },
    });
    // As in Chromium 159, which returns a promise. An effect that hands it on to React crashes the tool.
    Element.prototype.scrollIntoView = (() => Promise.resolve()) as never;
    document.body.innerHTML = '<div id="root"></div>';
    root = createRoot(document.getElementById("root")!);
    await act(async () => root.render(<App />));
    await settle();
});
afterEach(() => act(async () => root.unmount()));

it("gives the role to every ticked team when nothing gets in the way", async () => {
    await askToAssign();
    await press("dialog button", "Apply to");
    expect(environments.a.writes).toHaveLength(2);
    expect(environments.b.writes).toEqual([]);
    expect(page()).toContain("Saved 2 of 2 changes.");
});

it("writes nothing once the connection was switched while the confirmation was open", async () => {
    await askToAssign();
    await act(async () => switchTo("b"));
    await settle();
    expect(dialog()).toBeNull();
    expect(environments.a.writes).toEqual([]);
    expect(environments.b.writes).toEqual([]);
    expect(page()).toMatch(CHANGED);
});

it("asks the host before every write, in case no event came", async () => {
    await askToAssign();
    replace("associate", (real) => async (...args) => {
        const answer = await real(...args);
        active = "b";
        return answer;
    });
    await press("dialog button", "Apply to");
    expect(environments.a.writes).toHaveLength(1);
    expect(environments.b.writes).toEqual([]);
    expect(page()).toContain("Saved 1 of 2 changes, 1 not attempted.");
});

it("says so when the connection is switched while a change is being sent", async () => {
    await askToAssign();
    replace("associate", (real) => async (...args) => {
        switchTo("b");
        return real(...args);
    });
    await press("dialog button", "Apply to");
    expect(environments.b.writes).toHaveLength(1);
    expect(page()).toContain("It may have reached the other environment");
    expect(page()).toContain("Saved 0 of 2 changes");
});

it("shows no rows if the connection changed while they were read, with or without an event", async () => {
    for (const change of [() => switchTo("b"), () => (active = "b")]) {
        active = "a";
        const { queryData } = window.dataverseAPI;
        replace("queryData", (real) => async (path) => {
            const answer = await real(path);
            if (path.startsWith("teams")) change();
            return answer;
        });
        await click("Load / Refresh");
        Object.assign(window.dataverseAPI, { queryData });
        expect(page()).toContain("Load failed: The connection has changed");
        expect(document.querySelectorAll("[role=option]")).toHaveLength(0);
    }
});

it("is not disturbed by news about other connections while it loads", async () => {
    await click("Load / Refresh");
    await act(async () => switchTo("b"));
    replace("queryData", (real) => async (...args) => {
        listeners.forEach((listener) => listener({}, { event: "connection:updated", data: { id: "z", isActive: true } }));
        await new Promise((resolve) => setTimeout(resolve, 2));
        return real(...args);
    });
    await click("Load / Refresh");
    await settle();
    await click("Salesperson");
    expect(page()).toContain("First team of b");
    expect(page()).not.toMatch(CHANGED);
});

it("can load again after a switch although the host never answers", async () => {
    await askToAssign();
    await press("dialog button", "Back");
    const { queryData } = window.dataverseAPI;
    replace("queryData", () => () => new Promise(() => {}));
    await click("Review 2 changes");
    expect(document.querySelector("dialog.busy")).not.toBeNull();
    await act(async () => switchTo("b"));
    await settle();
    expect(document.querySelector("dialog.busy")).toBeNull();
    Object.assign(window.dataverseAPI, { queryData });
    await click("Load / Refresh");
    await click("Salesperson");
    expect(page()).toContain("First team of b");
});

it("stays locked while a change is on its way, and says why", async () => {
    await askToAssign();
    replace("associate", () => () => new Promise(() => {}));
    await press("dialog button", "Apply to");
    await act(async () => switchTo("b"));
    await settle();
    expect(document.querySelector("dialog.busy")).not.toBeNull();
    expect(document.querySelector(".busy [role=status]")!.textContent).toContain("check both environments");
});

/** Ticks one team for one role. */
const ask = async () => {
    await click("Load / Refresh");
    if (!document.querySelector("[role=option][aria-selected=true]")) await click("Salesperson");
    if (!page().includes("Review 1 change")) await click("First team of a");
};
const alertText = () => [...document.querySelectorAll("[role=alert]")].map((element) => element.textContent).join("|");

it("notices that the connection was switched away and back while it read the current roles", async () => {
    await ask();
    // By the time the host answers the question for the connection, it is the first one again.
    const { connections } = window.toolboxAPI;
    const real = connections.getActiveConnection;
    connections.getActiveConnection = () => Promise.resolve().then(real);
    replace("queryData", (real) => async (path) => {
        await act(async () => (switchTo("b"), switchTo("a")));
        return real(path);
    });
    await click("Review 1 change");
    expect(dialog()).toBeNull();
    expect(alertText()).toMatch(CHANGED);
});

it("asks for no confirmation if the connection changed without an event, before or while it read", async () => {
    await ask();
    active = "b";
    environments.b.requests = [];
    await click("Review 1 change");
    expect(environments.b.requests).toEqual([]);
    expect(dialog()).toBeNull();
    expect(alertText()).toMatch(CHANGED);

    active = "a";
    await ask();
    replace("queryData", (real) => async (path) => {
        const answer = await real(path);
        active = "b";
        return answer;
    });
    await click("Review 1 change");
    expect(dialog()).toBeNull();
    expect(alertText()).toMatch(CHANGED);
});

it("lets the user cancel a load or read that gets no answer, and ignores what comes late", async () => {
    await ask();
    const { queryData } = window.dataverseAPI;
    const late: (() => void)[] = [];
    replace("queryData", (real) => (path) => new Promise((resolve) => late.push(() => resolve(real(path)))));
    for (const start of ["Review 1 change", "Load / Refresh"]) {
        await click(start);
        expect(document.querySelector("dialog.busy")).not.toBeNull();
        await click("Cancel");
        expect(document.querySelector("dialog.busy")).toBeNull();
        expect(alertText()).toBe("");
        await act(async () => late.forEach((answer) => answer()));
        await settle();
        expect(dialog()).toBeNull();
        expect(document.querySelector(".busy [role=status]")).toBeNull();
    }
    Object.assign(window.dataverseAPI, { queryData });
    await click("Review 1 change");
    expect(dialog()).not.toBeNull();
});

it("says that a file was saved, also if the connection was switched meanwhile", async () => {
    await askToAssign();
    saveFile = () => (switchTo("b"), "roles.json");
    await press("dialog button", "Save current roles");
    expect(page()).toContain("Saved to roles.json");
    expect(page()).not.toContain("Could not save");
});

it("shows a problem until it is closed, and only one line when all went well", async () => {
    environments.a.refuse = (target) => (target === guid(2) ? "0x80040220: No." : undefined);
    await askToAssign();
    await press("dialog button", "Apply to");
    await act(async () => void dialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(dialog()!.textContent).toContain("Saved 1 of 2 changes, 1 failed.");
    await press("dialog button", "Close");
    expect(dialog()).toBeNull();
    expect(document.querySelector(".message.error")!.textContent).toContain("Saved 1 of 2 changes, 1 failed. Env a");
    // What failed is still there to try again.
    environments.a.refuse = () => undefined;
    await click("Review 1 change");
    expect(dialog()!.textContent).toContain("Give Salesperson to Second team of a?");
    await press("dialog button", "Apply to");
    expect(dialog()).toBeNull();
    expect(document.querySelector(".message.done")!.textContent).toContain("Saved 1 of 1 change. Env a");
    expect(button("No changes yet")).toBeDefined();
});

it("says what to do when a change gets no answer, after a while or once the user cancels", async () => {
    const timers: (() => void)[] = [];
    const real = window.setTimeout;
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, delay?: number) => (delay && delay >= 10_000 ? timers.push(run) : real(run, delay))) as typeof setTimeout);
    for (const isPatient of [true, false]) {
        await askToAssign();
        replace("associate", () => () => new Promise(() => {}));
        await press("dialog button", "Apply to");
        const text = () => document.querySelector(".busy [role=status]")!.textContent;
        expect(text()).not.toContain("Waiting");
        if (isPatient) await act(async () => timers.at(-1)!());
        else await click("Stop after this change");
        expect(text()).toContain("Waiting for the answer");
        expect(document.querySelector("dialog.busy")).not.toBeNull();
        await act(async () => root.unmount());
        document.body.innerHTML = '<div id="root"></div>';
        root = createRoot(document.getElementById("root")!);
        await act(async () => root.render(<App />));
    }
    spy.mockRestore();
});

const button = (text: string) => [...document.querySelectorAll("button")].find((candidate) => candidate.textContent === text);
const environment = () => document.querySelector(".environment")!.textContent;

it("shows the environment before anything is loaded, and marks production", async () => {
    expect(environment()).toBe("Environment: Env a, Dev");
    expect(document.querySelector(".band")).toBeNull();
    const { connections } = window.toolboxAPI;
    const real = connections.getActiveConnection;
    connections.getActiveConnection = async () => ({ ...(await real())!, environment: "Production" });
    await act(async () => switchTo("b"));
    await settle();
    expect(environment()).toBe("Environment: Env b, Production");
    expect(document.querySelector(".band")!.textContent).toBe("PRODUCTION, Env b");
});

it("clears rows, ticks and changes after a switch, and says how to go on", async () => {
    await ask();
    await act(async () => switchTo("b"));
    await settle();
    expect(document.querySelectorAll("[role=option], [role=checkbox]")).toHaveLength(0);
    expect(page()).toContain("The connection changed to Env b. Click Load / Refresh.");
    // The ids are the same in both environments, so a tick that stayed would show.
    await click("Load / Refresh");
    expect(roleRows()).toHaveLength(1);
    expect(document.querySelectorAll("[role=option][aria-selected=true]")).toHaveLength(0);
    expect(button("No changes yet")!.getAttribute("aria-disabled")).toBe("true");
});

it("starts the question on its title, so that Enter changes nothing", async () => {
    await askToAssign();
    expect(document.activeElement!.textContent).toBe("Give Salesperson to 2 teams?");
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(dialog()).toBeNull();
    // Escape closed the question only.
    expect(page()).toContain("Salesperson goes to 2 teams");
    expect(environments.a.writes).toEqual([]);
});

it("keeps the last result to look at and copy, until the next switch", async () => {
    await askToAssign();
    await press("dialog button", "Apply to");
    await click("Show result");
    await press("dialog button", "Copy");
    expect(copied).toMatch(/^Finished\nEnvironment: Env a\n.*\nSaved 2 of 2 changes\.\n/);
    expect(copied).toContain("- First team of a + Salesperson (Sales)");
    await press("dialog button", "Close");
    await act(async () => switchTo("b"));
    await settle();
    expect(button("Show result")).toBeUndefined();
});

it("keeps no line of the last result after the next load", async () => {
    await askToAssign();
    await press("dialog button", "Apply to");
    expect(button("Show result")).toBeDefined();
    await click("Load / Refresh");
    expect(button("Show result")).toBeUndefined();
});

it("shows a result that comes after a switch once, and leaves no line about the other environment", async () => {
    await askToAssign();
    replace("associate", (real) => async (...args) => {
        switchTo("b");
        return real(...args);
    });
    await press("dialog button", "Apply to");
    expect(dialog()!.textContent).toContain("Saved 0 of 2 changes");
    await press("dialog button", "Close");
    expect(dialog()).toBeNull();
    expect(button("Show result")).toBeUndefined();
});

it("takes a role away, and writes only what is still needed", async () => {
    const holds = (team: number) => ({ teamid: guid(team), roleid: guid(10) });
    environments.a.sets.teamrolescollection = [holds(1), holds(2)];
    environments.a.sets.teammemberships = [1, 2, 3].map(() => ({ teamid: guid(1) }));
    await click("Load / Refresh");
    await click("Salesperson");
    await click("First team of a");
    await click("Second team of a");
    expect(page()).toContain("Salesperson leaves 2 teams");
    // Somebody else was faster with the second one, and gave the first one another role.
    environments.a.sets.teamrolescollection = [holds(1), { teamid: guid(1), roleid: guid(99) }];
    await click("Review 2 changes");
    expect(dialog()!.textContent).toContain("Take Salesperson from First team of a?3 people can lose access.There is no undo.");
    // The other role is not in the list, but it is there.
    expect(dialog()!.textContent).not.toContain("No role left");
    await press("dialog button", "Apply to");
    expect(environments.a.writes).toEqual([["disassociate", "team", guid(1), "teamroles_association", guid(10)]]);
});

it("keeps changes over a refresh, but never undoes what somebody else did", async () => {
    environments.a.sets.roles.push({ roleid: guid(11), name: "Support", ...businessUnit(90, "Sales") });
    await ask();
    environments.a.sets.teamrolescollection = [{ teamid: guid(1), roleid: guid(11) }];
    await click("Load / Refresh");
    await click("Review 1 change");
    expect(dialog()!.textContent).toContain("Keeps Support");
    await press("dialog button", "Apply to");
    expect(environments.a.writes).toEqual([["associate", "team", guid(1), "teamroles_association", "role", guid(10)]]);
});

/** The same role from two business units, where a team can have it from any. */
const twoUnits = () => {
    environments.a.sets.organizations = [{ orgdborgsettings: "<EnableOwnershipAcrossBusinessUnits>true</EnableOwnershipAcrossBusinessUnits>" }];
    environments.a.sets.roles.push({ roleid: guid(12), name: "Salesperson", _parentrootroleid_value: guid(10), ...businessUnit(91, "Service") });
};
const roleRows = () => [...document.querySelectorAll<HTMLElement>("#what-list [role=option]")];

it("lists a role once for each business unit, and gives exactly the one that was picked", async () => {
    twoUnits();
    await click("Load / Refresh");
    expect(roleRows()).toHaveLength(2);
    expect(roleRows()[0].textContent).toContain("Sales");
    expect(roleRows()[1].textContent).toContain("Service");
    await act(async () => roleRows()[1].click());
    await click("First team of a");
    expect(page()).toContain("Salesperson (Service)");
    await click("Review 1 change");
    expect(dialog()!.textContent).toContain("Give Salesperson (Service) to First team of a?");
    await press("dialog button", "Apply to");
    expect(environments.a.writes).toEqual([["associate", "team", guid(1), "teamroles_association", "role", guid(12)]]);
});

it("lists only the roles of the business unit that was chosen", async () => {
    twoUnits();
    await click("Load / Refresh");
    await click("All business units");
    await press("[role^=menuitem]", "Service");
    expect(roleRows().map((row) => row.textContent)).toEqual([expect.stringContaining("Service")]);
});

it("lists only the roles of the solution that was chosen, with every copy, and keeps the choice over a refresh", async () => {
    twoUnits();
    environments.a.sets.roles.push({ roleid: guid(13), name: "Support", ...businessUnit(90, "Sales") });
    environments.a.sets.solutions = [{ solutionid: guid(50), uniquename: "core", friendlyname: "Sales Core", ismanaged: false }];
    environments.a.sets.solutioncomponents = [{ _solutionid_value: guid(50), objectid: guid(10) }];
    await click("Load / Refresh");
    expect(roleRows()).toHaveLength(3);
    await click("All solutions");
    await press("[role^=menuitem]", "Sales Core");
    const both = [expect.stringContaining("Salesperson, Sales"), expect.stringContaining("Salesperson, Service")];
    expect(roleRows().map((row) => row.textContent)).toEqual(both);
    await click("Load / Refresh");
    expect(roleRows().map((row) => row.textContent)).toEqual(both);
    // Without the solution there is nothing left to filter by, and nobody could take the filter off.
    environments.a.sets.solutions = [];
    await click("Load / Refresh");
    expect(roleRows()).toHaveLength(3);
});

it("works without the solutions, and says so", async () => {
    environments.a.denied = ["solutioncomponents"];
    await click("Load / Refresh");
    expect(roleRows()).toHaveLength(1);
    expect(button("All solutions")).toBeUndefined();
    expect(page()).toContain("The solutions could not be read");
});

it("says who would be left without any role", async () => {
    environments.a.sets.teamrolescollection = [{ teamid: guid(1), roleid: guid(10) }];
    await click("Load / Refresh");
    await click("Salesperson");
    await click("First team of a");
    await click("Review 1 change");
    expect(dialog()!.textContent).toContain("No role left");
});

it("takes one business unit's role away and leaves the other one", async () => {
    twoUnits();
    environments.a.sets.teamrolescollection = [10, 12].map((role) => ({ teamid: guid(1), roleid: guid(role) }));
    await click("Load / Refresh");
    await act(async () => roleRows()[0].click());
    await click("First team of a");
    await click("Review 1 change");
    expect(dialog()!.textContent).toContain("Keeps Salesperson (Service)");
    await press("dialog button", "Apply to");
    expect(environments.a.writes.map((write) => write.at(-1))).toEqual([guid(10)]);
});

it("still works when the members of the teams can't be read", async () => {
    environments.a.denied = ["teammemberships"];
    await ask();
    expect(page()).toContain("First team of a gets it. Nobody loses anything.");
    expect(page()).not.toContain("People");
});

/** The Role Inspector sends the roles of a record, either when it opens this tool or as the answer to Inspect. */
const send = (roleIds: number[], extra: object = {}) => ({ entity: "team", id: guid(1), roleIds: roleIds.map(guid), url: "https://a", ...extra });
const openWith = async (context: unknown, answer?: Promise<unknown>) => {
    await act(async () => root.unmount());
    Object.assign(window.toolboxAPI, { invocation: { getLaunchContext: async () => context, launchTool: () => answer } });
    root = createRoot(document.getElementById("root")!);
    await act(async () => root.render(<App />));
    await settle();
};
const picked = () => [...document.querySelectorAll("[role=option][aria-selected=true]")].map((row) => row.textContent);

it("loads and picks the roles that the Role Inspector opened it with, and changes nothing", async () => {
    await openWith(send([10, 77]));
    expect(picked()).toHaveLength(1);
    expect(picked()[0]).toContain("Salesperson");
    expect(page()).toContain("1 role of First team of a is picked. Nothing was changed. Now tick who should get it. 1 more role was sent, but not found here.");
    expect(environments.a.writes).toEqual([]);
    await click("Second team of a");
    await click("Review 1 change");
    await press("dialog button", "Apply to");
    expect(environments.a.writes).toHaveLength(1);
});

it("opens the list with the kind of record the roles are from", async () => {
    environments.a.sets.systemusers = [{ systemuserid: guid(5), fullname: "Anna", isdisabled: false, ...businessUnit(90, "Sales") }];
    await openWith(send([10], { entity: "systemuser", id: guid(5) }));
    expect(page()).toContain("1 role of Anna is picked.");
    expect(document.querySelector("#tab-users")!.getAttribute("aria-checked")).toBe("true");
});

it("picks exactly the copy that was sent", async () => {
    twoUnits();
    await openWith(send([12]));
    expect(picked()).toEqual([expect.stringContaining("Service")]);
    await click("Second team of a");
    await click("Review 1 change");
    await press("dialog button", "Apply to");
    expect(environments.a.writes.map((write) => write.at(-1))).toEqual([guid(12)]);
});

it("copies the roles of another team, each from the own business unit where that team has its own", async () => {
    twoUnits();
    environments.a.sets.teams[1] = { ...environments.a.sets.teams[1], ...businessUnit(91, "Service") };
    environments.a.sets.teamrolescollection = [{ teamid: guid(1), roleid: guid(10) }];
    await openWith(send([12]));
    await act(async () => [...document.querySelectorAll("tr.r")].find((row) => row.textContent!.includes("Second team"))!.querySelector<HTMLElement>(".turn")!.click());
    await click("Same roles as");
    await press("#finder [role=option]", "First team of a");
    await click("Review 1 change");
    await press("dialog button", "Apply to");
    expect(environments.a.writes.map((write) => write.at(-1))).toEqual([guid(12)]);
});

it("keeps no plan for roles of other business units once the environment has classic ones", async () => {
    const { sets } = environments.a;
    sets.organizations = [{ orgdborgsettings: "<EnableOwnershipAcrossBusinessUnits>true</EnableOwnershipAcrossBusinessUnits>" }];
    sets.roles.push({ roleid: guid(12), name: "Salesperson", _parentrootroleid_value: guid(10), ...businessUnit(91, "Service") });
    await openWith(send([12]));
    await click("Second team of a");
    expect(page()).toContain("Review 1 change");
    await click("Load / Refresh");
    expect(page()).toContain("Review 1 change");
    sets.organizations = [{ orgdborgsettings: "<OrgSettings />" }];
    await click("Load / Refresh");
    expect(page()).toContain("No changes yet");
});

it("takes no roles from another environment, or that it can't find", async () => {
    await openWith(send([10], { url: "https://b" }));
    expect(picked()).toEqual([]);
    expect(page()).toContain("No roles taken over: they are from https://b, and this tool is connected to Env a.");
    await openWith(send([77]));
    expect(page()).toContain("No roles taken over: none of the roles of First team of a was found here.");
});

it("keeps the roles for the next load when the first one fails", async () => {
    environments.a.denied = ["roles"];
    await openWith(send([10]));
    expect(page()).toContain("Load failed");
    environments.a.denied = [];
    await click("Load / Refresh");
    expect(picked()).toHaveLength(1);
});

/** Opens the Role Inspector for the first team. */
const inspect = async () => {
    await click("Load / Refresh");
    await click("Salesperson");
    await press("tr", "First team of a").catch(() => undefined);
    await act(async () => document.querySelector<HTMLElement>(".turn")!.click());
    await click("Inspect");
};

it("keeps the changes when roles come back from Inspect", async () => {
    environments.a.sets.roles.push({ roleid: guid(11), name: "Support", ...businessUnit(90, "Sales") });
    let release = (_: unknown) => {};
    await openWith(null, new Promise((resolve) => (release = resolve)));
    await inspect();
    expect(page()).toContain("Review 1 change");
    await act(async () => release(send([11])));
    await settle();
    expect(picked()).toHaveLength(1);
    expect(picked()[0]).toContain("Support");
    expect(page()).toContain("Review 1 change");
    expect(environments.a.writes).toEqual([]);
});

it("lets a running change finish before it takes roles over", async () => {
    let release = (_: unknown) => {};
    await openWith(null, new Promise((resolve) => (release = resolve)));
    await inspect();
    await click("Review 1 change");
    let finish = () => {};
    replace("associate", (real) => async (...args) => {
        await new Promise<void>((resolve) => (finish = resolve));
        return real(...args);
    });
    await press("dialog button", "Apply to");
    await act(async () => release(send([10])));
    await settle();
    expect(page()).not.toContain("is picked");
    await act(async () => finish());
    await settle();
    expect(environments.a.writes).toHaveLength(1);
    expect(page()).toContain("1 role of First team of a is picked");
});

it("refuses the roles when the connection was switched meanwhile", async () => {
    let release = (_: unknown) => {};
    await openWith(null, new Promise((resolve) => (release = resolve)));
    await inspect();
    await act(async () => switchTo("b"));
    await settle();
    await act(async () => release(send([10])));
    await settle();
    expect(picked()).toEqual([]);
    expect(page()).toContain("they are from https://a");
});
