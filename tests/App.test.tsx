// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import App from "../src/App";
import { businessUnit, FakeHost, guid } from "./fakeHost";

type Method = keyof FakeHost["api"];
type Call = (...args: string[]) => Promise<unknown>;

let active: string;
let environments: Record<string, FakeHost>;
let listeners: ((event: unknown, payload: unknown) => void)[];
let root: Root;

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
    await click("Add roles to team(s)");
};

beforeEach(async () => {
    active = "a";
    listeners = [];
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
            utils: { getCurrentTheme: async () => "light" },
        },
    });
    document.body.innerHTML = '<div id="root"></div>';
    root = createRoot(document.getElementById("root")!);
    await act(async () => root.render(<App />));
    await settle();
});
afterEach(() => act(async () => root.unmount()));

it("assigns the role to every checked team when nothing gets in the way", async () => {
    await askToAssign();
    await press("[role=dialog] button", "Assign roles");
    expect(environments.a.writes).toHaveLength(2);
    expect(environments.b.writes).toEqual([]);
    expect(page()).toContain("Assigned 2 of 2");
});

it("writes nothing once the connection was switched while the confirmation was open", async () => {
    await askToAssign();
    await act(async () => switchTo("b"));
    await press("[role=dialog] button", "Assign roles");
    expect(environments.a.writes).toEqual([]);
    expect(environments.b.writes).toEqual([]);
    expect(page()).toContain("The connection has changed");
});

it("asks the host before every write, in case no event came", async () => {
    await askToAssign();
    replace("associate", (real) => async (...args) => {
        const answer = await real(...args);
        active = "b";
        return answer;
    });
    await press("[role=dialog] button", "Assign roles");
    expect(environments.a.writes).toHaveLength(1);
    expect(environments.b.writes).toEqual([]);
    expect(page()).toContain("Assigned 1 of 2");
});

it("says so when the connection is switched while a change is being sent", async () => {
    await askToAssign();
    replace("associate", (real) => async (...args) => {
        switchTo("b");
        return real(...args);
    });
    await press("[role=dialog] button", "Assign roles");
    expect(environments.b.writes).toHaveLength(1);
    expect(page()).toContain("It may have reached the other environment");
    expect(page()).toContain("Assigned 0 of 2");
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
    expect(page()).not.toContain("The connection has changed");
});

it("can load again after a switch although the host never answers", async () => {
    await askToAssign();
    await press("[role=dialog] button", "Cancel");
    const { queryData } = window.dataverseAPI;
    replace("queryData", () => () => new Promise(() => {}));
    await click("Add roles to team(s)");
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
    await press("[role=dialog] button", "Assign roles");
    await act(async () => switchTo("b"));
    await settle();
    expect(loadButton().disabled).toBe(true);
    expect(document.querySelector("[role=status]")!.textContent).toContain("check both environments");
});
