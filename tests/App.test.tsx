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
const page = () => document.body.textContent ?? "";
const loadButton = () => [...document.querySelectorAll("button")].find((button) => button.textContent === "Load / Refresh")!;
const askToAssign = async () => {
    await click("Load / Refresh");
    await click("First team of a");
    await click("Second team of a");
    await click("Salesperson");
    await click("Add roles to teams");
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

it("adds the role to every checked team when nothing gets in the way", async () => {
    await askToAssign();
    await press("[role=dialog] button", "Add roles");
    expect(environments.a.writes).toHaveLength(2);
    expect(environments.b.writes).toEqual([]);
    expect(page()).toContain("Added 2 of 2");
});

it("writes nothing once the connection was switched while the confirmation was open", async () => {
    await askToAssign();
    await act(async () => switchTo("b"));
    await settle();
    expect(document.querySelector("[role=dialog]")).toBeNull();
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
    await press("[role=dialog] button", "Add roles");
    expect(environments.a.writes).toHaveLength(1);
    expect(environments.b.writes).toEqual([]);
    expect(page()).toContain("Added 1 of 2");
});

it("says so when the connection is switched while a change is being sent", async () => {
    await askToAssign();
    replace("associate", (real) => async (...args) => {
        switchTo("b");
        return real(...args);
    });
    await press("[role=dialog] button", "Add roles");
    expect(environments.b.writes).toHaveLength(1);
    expect(page()).toContain("It may have reached the other environment");
    expect(page()).toContain("Added 0 of 2");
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
    expect(page()).toContain("First team of b");
    expect(page()).not.toMatch(CHANGED);
});

it("can load again after a switch although the host never answers", async () => {
    await askToAssign();
    await press("[role=dialog] button", "Cancel");
    const { queryData } = window.dataverseAPI;
    replace("queryData", () => () => new Promise(() => {}));
    await click("Add roles to teams");
    expect(loadButton().disabled).toBe(true);
    await act(async () => switchTo("b"));
    await settle();
    expect(loadButton().disabled).toBe(false);
    Object.assign(window.dataverseAPI, { queryData });
    await click("Load / Refresh");
    expect(page()).toContain("First team of b");
});

it("stays locked while a change is on its way, and says why", async () => {
    await askToAssign();
    replace("associate", () => () => new Promise(() => {}));
    await press("[role=dialog] button", "Add roles");
    await act(async () => switchTo("b"));
    await settle();
    expect(loadButton().disabled).toBe(true);
    expect(document.querySelector(".busy [role=status]")!.textContent).toContain("check both environments");
});

/** Checks one row and one role, and asks to add the role. */
const ask = async () => {
    await click("Load / Refresh");
    await click("First team of a");
    await click("Salesperson");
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
    await click("Add roles to teams");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(alertText()).toMatch(CHANGED);
});

it("asks for no confirmation if the connection changed without an event, before or while it read", async () => {
    await ask();
    active = "b";
    environments.b.requests = [];
    await click("Add roles to teams");
    expect(environments.b.requests).toEqual([]);
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(alertText()).toMatch(CHANGED);

    active = "a";
    await ask();
    replace("queryData", (real) => async (path) => {
        const answer = await real(path);
        active = "b";
        return answer;
    });
    await click("Add roles to teams");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(alertText()).toMatch(CHANGED);
});

it("lets the user cancel a load or read that gets no answer, and ignores what comes late", async () => {
    await ask();
    const { queryData } = window.dataverseAPI;
    const late: (() => void)[] = [];
    replace("queryData", (real) => (path) => new Promise((resolve) => late.push(() => resolve(real(path)))));
    for (const start of ["Add roles to teams", "Load / Refresh"]) {
        await click(start);
        expect(loadButton().disabled).toBe(true);
        await click("Cancel");
        expect(loadButton().disabled).toBe(false);
        expect(alertText()).toBe("");
        await act(async () => late.forEach((answer) => answer()));
        await settle();
        expect(document.querySelector("[role=dialog]")).toBeNull();
        expect(document.querySelector(".busy [role=status]")).toBeNull();
    }
    Object.assign(window.dataverseAPI, { queryData });
    await click("Add roles to teams");
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
});

it("says that a file was saved, also if the connection was switched meanwhile", async () => {
    await askToAssign();
    saveFile = () => (switchTo("b"), "roles.json");
    await press("[role=dialog] button", "Save current roles");
    expect(page()).toContain("Saved to roles.json");
    expect(page()).not.toContain("Could not save");
});

it("keeps the result on screen until it is closed", async () => {
    await askToAssign();
    await press("[role=dialog] button", "Add roles");
    await act(async () => void document.querySelector("[role=alertdialog]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await act(async () => document.querySelector<HTMLElement>(".fui-DialogSurface__backdrop")!.click());
    await settle();
    expect(page()).toContain("Added 2 of 2");
    await press("[role=alertdialog] button", "Close");
    expect(document.querySelector("[role=alertdialog]")).toBeNull();
    expect(document.querySelector(".message.done")!.textContent).toContain("Added 2 of 2");
});

it("says what to do when a change gets no answer, after a while or once the user cancels", async () => {
    const timers: (() => void)[] = [];
    const real = window.setTimeout;
    const spy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, delay?: number) => (delay && delay >= 10_000 ? timers.push(run) : real(run, delay))) as typeof setTimeout);
    for (const isPatient of [true, false]) {
        await askToAssign();
        replace("associate", () => () => new Promise(() => {}));
        await press("[role=dialog] button", "Add roles");
        const text = () => document.querySelector(".busy [role=status]")!.textContent;
        expect(text()).not.toContain("Waiting");
        if (isPatient) await act(async () => timers.at(-1)!());
        else await click("Stop after this change");
        expect(text()).toContain("Waiting for the answer");
        expect(loadButton().disabled).toBe(true);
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
    expect(environment()).toBe("Environment: Env a");
    expect(button("Add roles to teams")!.getAttribute("aria-disabled")).toBe("true");
    const { connections } = window.toolboxAPI;
    const real = connections.getActiveConnection;
    connections.getActiveConnection = async () => ({ ...(await real())!, environment: "Production" });
    await act(async () => switchTo("b"));
    await settle();
    expect(environment()).toBe("Environment: Env bProduction");
});

it("clears rows and checks after a switch, and says how to go on", async () => {
    await ask();
    await act(async () => switchTo("b"));
    await settle();
    expect(document.querySelectorAll("[role=option]")).toHaveLength(0);
    expect(page()).toContain("The connection changed to Env b. Click Load / Refresh.");
    expect(button("Add roles to teams")!.getAttribute("aria-disabled")).toBe("true");
    // The ids are the same in both environments, so a check that stayed would show.
    await click("Load / Refresh");
    expect(document.querySelectorAll("[role=option]")).toHaveLength(3);
    expect(document.querySelectorAll("[role=option][aria-selected=true]")).toHaveLength(0);
});

it("explains what is missing instead of switching the buttons off", async () => {
    await click("Load / Refresh");
    await click("Add roles to teams");
    expect(alertText()).toBe("Error: Check at least one team and one role.");
});

it("starts the confirmation on Cancel", async () => {
    await askToAssign();
    expect(document.activeElement!.textContent).toBe("Cancel");
});

it("keeps the last result to look at and copy, until the next switch", async () => {
    await askToAssign();
    await press("[role=dialog] button", "Add roles");
    await press("[role=alertdialog] button", "Copy");
    expect(copied).toMatch(/^Finished\nEnvironment: Env a\n.*\nAdded 2 of 2 role assignments\.\n/);
    expect(copied).toContain("- First team of a + Salesperson (Sales)");
    await press("[role=alertdialog] button", "Close");
    await click("Show result");
    expect(page()).toContain("Added 2 of 2");
    await press("[role=alertdialog] button", "Close");
    await act(async () => switchTo("b"));
    await settle();
    expect(button("Show result")).toBeUndefined();
});

it("says in the action bar how many checked rows the search hides", async () => {
    await ask();
    expect(page()).not.toContain("hidden by the search");
    const search = document.querySelector<HTMLInputElement>('input[aria-label="Search teams"]')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "second");
        search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.querySelector("footer")!.textContent).toContain("1 checked row is hidden by the search.");
    await click("Add roles to teams");
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("1 checked row is hidden by the search. It is included.");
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
const checked = () => [...document.querySelectorAll("[role=option][aria-selected=true]")].map((row) => row.textContent);

it("loads and checks the roles that the Role Inspector opened it with, and changes nothing", async () => {
    await openWith(send([10, 77]));
    expect(checked()).toHaveLength(1);
    expect(checked()[0]).toContain("Salesperson");
    expect(page()).toContain('1 role of First team of a is checked. Nothing was changed. Now check the teams that should get it, and click "Add roles to teams". 1 more role was sent, but not found here.');
    expect(environments.a.writes).toEqual([]);
    await click("Second team of a");
    await click("Add roles to teams");
    await press("[role=dialog] button", "Add roles");
    expect(environments.a.writes).toHaveLength(1);
});

it("shows the kind of record the roles are from", async () => {
    environments.a.sets.systemusers = [{ systemuserid: guid(5), fullname: "Anna", isdisabled: false, ...businessUnit(90, "Sales") }];
    await openWith(send([10], { entity: "systemuser", id: guid(5) }));
    expect(page()).toContain("1 role of Anna is checked.");
    expect(page()).toContain("Add roles to users");
});

it("takes no roles from another environment, or that it can't find", async () => {
    await openWith(send([10], { url: "https://b" }));
    expect(checked()).toEqual([]);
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
    expect(checked()).toHaveLength(1);
});

it("asks before it replaces what is checked, also when the answer comes from Inspect", async () => {
    environments.a.sets.roles.push({ roleid: guid(11), name: "Support", ...businessUnit(90, "Sales") });
    for (const [answer, names] of [["Cancel", ["First team of a", "Salesperson"]], ["Replace", ["Support"]]] as const) {
        let release = (_: unknown) => {};
        await openWith(null, new Promise((resolve) => (release = resolve)));
        await click("Load / Refresh");
        await click("First team of a");
        await click("Salesperson");
        await click("Inspect");
        await act(async () => release(send([11])));
        await settle();
        expect(document.querySelector("[role=dialog]")!.textContent).toContain("Replace what is checked now with 1 role of First team of a?");
        await press("[role=dialog] button", answer);
        expect(checked()).toHaveLength(names.length);
        for (const name of names) expect(checked().join()).toContain(name);
    }
    expect(environments.a.writes).toEqual([]);
});

it("lets a running change finish before it takes roles over", async () => {
    let release = (_: unknown) => {};
    await openWith(null, new Promise((resolve) => (release = resolve)));
    await click("Load / Refresh");
    await click("First team of a");
    await click("Inspect");
    await click("Salesperson");
    await click("Add roles to teams");
    let finish = () => {};
    replace("associate", (real) => async (...args) => {
        await new Promise<void>((resolve) => (finish = resolve));
        return real(...args);
    });
    await press("[role=dialog] button", "Add roles");
    await act(async () => release(send([10])));
    await settle();
    expect(page()).not.toContain("Replace what is checked");
    await act(async () => finish());
    await settle();
    // The result comes first.
    expect(page()).toContain("Added 1 of 1");
    expect(page()).not.toContain("Replace what is checked");
    await press("[role=alertdialog] button, [role=dialog] button", "Close");
    expect(page()).toContain("Replace what is checked");
});

it("drops the question when the connection is switched", async () => {
    let release = (_: unknown) => {};
    await openWith(null, new Promise((resolve) => (release = resolve)));
    await click("Load / Refresh");
    await click("First team of a");
    await click("Inspect");
    await act(async () => release(send([10])));
    await settle();
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
    await act(async () => switchTo("b"));
    await settle();
    expect(document.querySelector("[role=dialog]")).toBeNull();
    await click("Load / Refresh");
    expect(checked()).toEqual([]);
    expect(page()).toContain("they are from https://a");
});
