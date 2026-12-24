import { Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, FluentProvider, Input, ProgressBar, Spinner, Tab, TabList, webDarkTheme, webLightTheme } from "@fluentui/react-components";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { applyOperations, loadHeldRoles, loadRoleData } from "./data/dataverse";
import { message } from "./data/query";
import { planChanges, type Plan } from "./domain/plan";
import { parseTakeOver, rowsFor, type TakeOver } from "./domain/takeOver";
import { onePerRole, type BusinessUnitMode, type ChangeAction, type HeldRoles, type RoleData, type SecurityRole, type Target, type TargetType } from "./domain/types";
import { openInInspector } from "./ui/inspector";
import { confirmation, hiddenText, nothingToChange, summarize, type Confirmation } from "./ui/messages";
import { Environment } from "./ui/Environment";
import { focusFirst, Lines, ResultDialog, Target as ChangeTarget, type Summary } from "./ui/Result";
import { SelectionList, type Column } from "./ui/SelectionList";
import type { JobKind } from "./domain/session";
import { Cancelled, CHANGED, changedTo, useConnection, useSession, useTheme, useWaitingText, type Connection, type Job } from "./ui/useHost";

interface Data extends RoleData {
    connection: Connection;
}

interface Pending {
    action: ChangeAction;
    connection: Connection;
    plan: Plan;
    held: HeldRoles;
    confirmation: Confirmation;
}

interface Progress {
    completed: number;
    total: number;
    startedAt: number;
    stopping?: boolean;
}

const NONE: ReadonlySet<string> = new Set();
const MODE_LABEL: Record<BusinessUnitMode, string> = { modernized: "modernized", classic: "classic", unknown: "could not be read" };

const ROLE_COLUMNS: Column<SecurityRole>[] = [
    { header: "Security Role", width: "1.4fr", value: (role) => role.name },
    { header: "Business Unit", width: "1fr", value: (role) => role.businessUnitName },
];
const CLASSIC_ROLE_COLUMNS = ROLE_COLUMNS.slice(0, 1);
const TARGET_COLUMNS: Record<TargetType, Column<Target>[]> = {
    team: [
        { header: "Team", width: "1.4fr", value: (team) => team.name },
        { header: "Business Unit", width: "1fr", value: (team) => team.businessUnitName },
        { header: "Type", width: "0.7fr", isOptional: true, value: (team) => team.teamType },
    ],
    user: [
        { header: "User", width: "1.4fr", value: (user) => user.name },
        { header: "Business Unit", width: "1fr", value: (user) => user.businessUnitName },
        { header: "Disabled", width: "70px", value: (user) => (user.isDisabled ? "Yes" : "") },
    ],
};

const matches = (filter: string, ...fields: string[]) => {
    const query = filter.trim().toLocaleLowerCase();
    return !query || fields.some((field) => field.toLocaleLowerCase().includes(query));
};
const toggled = (current: ReadonlySet<string>, ids: string[], checked: boolean): ReadonlySet<string> => {
    const next = new Set(current);
    ids.forEach((id) => (checked ? next.add(id) : next.delete(id)));
    return next;
};
const countOf = (count: number, noun: string) => `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;
const notFound = (missing: number) => (missing === 1 ? "1 more role was sent, but not found here. Click Load / Refresh if it is new." : `${missing.toLocaleString()} more roles were sent, but not found here. Click Load / Refresh if they are new.`);
const timeLeft = ({ completed, total, startedAt }: Progress) => {
    const seconds = Math.ceil(((Date.now() - startedAt) / completed) * (total - completed) / 1000);
    return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`;
};

export default function App() {
    const theme = useTheme();
    const [loaded, setLoaded] = useState<Data>();
    const [type, setType] = useState<TargetType>("team");
    const [roleFilter, setRoleFilter] = useState("");
    const [targetFilter, setTargetFilter] = useState("");
    const [checkedRoleIds, setCheckedRoleIds] = useState(NONE);
    const [checkedTargetIds, setCheckedTargetIds] = useState(NONE);
    const [ignoreAgentTeams, setIgnoreAgentTeams] = useState(true);
    const [allBusinessUnits, setAllBusinessUnits] = useState(false);
    const [busy, setBusy] = useState("");
    const [progress, setProgress] = useState<Progress>();
    const [error, setError] = useState("");
    const [pending, setPending] = useState<Pending>();
    /** The latest result, and whether it is on screen. It can be opened again until the next change or switch. */
    const [result, setResult] = useState<{ summary: Summary; when: string; isOpen: boolean }>();
    const [backup, setBackup] = useState("");
    /** Roles the Role Inspector has sent. They wait until the lists are there and nothing else is going on. */
    const [takeOver, setTakeOver] = useState<TakeOver>();
    const [notice, setNotice] = useState("");
    const cancel = useRef<AbortController>();
    const main = useRef<HTMLElement>(null);
    const actionButton = useRef<HTMLButtonElement | null>(null);
    const session = useSession();
    const connectionChanged = session.phase === "stale";
    const connection = useConnection(session.phase);
    // After a switch nothing of the old environment stays on screen.
    const data = connectionChanged ? undefined : loaded;
    /** The environment that what runs right now is about. A load has none until it has asked. */
    const [busyIn, setBusyIn] = useState<string>();
    const waitingText = useWaitingText({ isWriting: Boolean(progress), isSwitched: session.isSwitchedWrite, isStopping: Boolean(progress?.stopping), progress: progress?.completed });

    const isClassic = data?.businessUnitMode === "classic";
    const roles = useMemo(() => (data ? (isClassic ? onePerRole(data.roles) : data.roles) : []), [data, isClassic]);
    const targets = useMemo(() => (data ? (type === "user" ? data.users : data.teams.filter((team) => !(ignoreAgentTeams && team.isAgentTeam))) : []), [data, type, ignoreAgentTeams]);
    const shownRoles = useMemo(() => roles.filter((role) => matches(roleFilter, role.name, isClassic ? "" : role.businessUnitName)), [roles, isClassic, roleFilter]);
    const shownTargets = useMemo(() => targets.filter((target) => matches(targetFilter, target.name, target.businessUnitName)), [targets, targetFilter]);
    const checkedRoles = useMemo(() => roles.filter((role) => checkedRoleIds.has(role.id)), [roles, checkedRoleIds]);
    // Only the list on screen counts: users checked earlier never join a change to teams.
    const checkedTargets = useMemo(() => targets.filter((target) => checkedTargetIds.has(target.id)), [targets, checkedTargetIds]);

    // What was asked about the old connection has no answer any more. A result still counts while it is on screen.
    useEffect(() => {
        if (!connectionChanged) return;
        setPending(undefined);
        setResult((current) => (current?.isOpen ? current : undefined));
    }, [connectionChanged]);

    const hiddenCount = useMemo(() => {
        const shownIds = new Set([...shownRoles, ...shownTargets].map((row) => row.id));
        return [...checkedRoles, ...checkedTargets].filter((row) => !shownIds.has(row.id)).length;
    }, [shownRoles, shownTargets, checkedRoles, checkedTargets]);

    // Keeps the keyboard out of the page while something runs, not only the mouse.
    useLayoutEffect(() => {
        if (main.current) main.current.inert = Boolean(busy);
    }, [busy]);

    /** Runs one job of the session machine. What the job read may only be used after job.verify. */
    const run = async (kind: JobKind, label: string, title: string, work: (job: Job, progress: (text: string) => void) => Promise<void>) => {
        const job = session.start(kind);
        if (!job) return connectionChanged ? setError(CHANGED) : undefined;
        setBusy(label);
        setBusyIn(kind === "load" ? undefined : loaded?.connection.name);
        setError("");
        let done = false;
        try {
            await job.until(
                work(job, (text) => {
                    job.check(); // Also ends the paging of a job that a switch has ended.
                    setBusy(text);
                }),
            );
            done = true;
        } catch (cause) {
            if (!(cause instanceof Cancelled)) setError(`${title}: ${message(cause)}`);
        } finally {
            job.end(done);
            setBusy("");
            setProgress(undefined);
        }
    };

    const load = () =>
        run("load", "Loading teams, users and security roles...", "Load failed", async (job, progress) => {
            actionButton.current = null;
            const connection = await job.connect();
            const loaded = await loadRoleData(progress);
            await job.verify();
            setLoaded({ ...loaded, connection });
            setCheckedRoleIds(NONE);
            setCheckedTargetIds(NONE);
            setBackup("");
            setNotice("");
        });

    const received = (sent?: TakeOver) => {
        if (!sent) return;
        setTakeOver(sent);
        // Does nothing while something else runs. Then the roles wait for it, or for the user's own click.
        if (session.phase !== "ready") void load();
    };
    const latestReceived = useRef(received);
    latestReceived.current = received;
    useEffect(() => {
        // Older ToolBox versions have no tool-to-tool launch.
        void window.toolboxAPI.invocation?.getLaunchContext().then((context) => latestReceived.current(parseTakeOver(context)), () => undefined);
    }, []);

    const offer = useMemo(() => {
        if (!takeOver || !data || busy || pending || result?.isOpen) return undefined;
        const owner = (takeOver.type === "user" ? data.users : data.teams).find((target) => target.id === takeOver.id);
        return { ...takeOver, ...rowsFor(takeOver.roleIds, data.roles, isClassic), from: owner?.name ?? `a ${takeOver.type} that is not in the list`, isSameEnvironment: takeOver.url === data.connection.url };
    }, [takeOver, data, isClassic, busy, pending, result]);
    const isRefused = offer && (!offer.isSameEnvironment || offer.rows.length === 0);
    const hasChecked = checkedRoleIds.size + checkedTargetIds.size > 0;

    /** Only checks the roles. Who gets them, and whether they are added at all, stays with the user. */
    const accept = ({ type, rows, missing, from }: NonNullable<typeof offer>) => {
        setTakeOver(undefined);
        setCheckedRoleIds(new Set(rows.map((role) => role.id)));
        setCheckedTargetIds(NONE);
        setRoleFilter("");
        setTargetFilter("");
        setType(type);
        setBackup("");
        setError("");
        const [is, them] = rows.length === 1 ? ["is", "it"] : ["are", "them"];
        setNotice(`${countOf(rows.length, "role")} of ${from} ${is} checked. Nothing was changed. Now check the ${type}s that should get ${them}, and click "Add roles to ${type}(s)".${missing ? ` ${notFound(missing)}` : ""}`);
    };

    useEffect(() => {
        if (!offer) return;
        if (!isRefused) return hasChecked ? undefined : accept(offer);
        setTakeOver(undefined);
        setError(offer.isSameEnvironment ? `No roles taken over: none of the roles of ${offer.from} was found here.` : `No roles taken over: they are from ${offer.url}, and this tool is connected to ${data?.connection.name}.`);
    }, [offer]);

    /** Reads what the checked rows hold right now, then shows every change for confirmation. */
    const ask = (action: ChangeAction, button: HTMLButtonElement) => {
        if (!data) return;
        actionButton.current = button;
        setBackup("");
        setNotice("");
        if (checkedTargets.length === 0 || checkedRoles.length === 0) return setError(`Check at least one ${type} and one role.`);
        void run("read", "Reading current roles...", "Could not prepare the change", async (job, progress) => {
            await job.verify();
            const onProgress = (done: number) => progress(`Reading current roles... ${done.toLocaleString()} of ${checkedTargets.length.toLocaleString()} ${type}s`);
            const held = await loadHeldRoles(type, checkedTargets.map((target) => target.id), onProgress);
            await job.verify();
            const { businessUnitMode, connection, roles: allRoles } = data;
            const plan = planChanges({ action, allBusinessUnits, targets: checkedTargets, checkedRoles, allRoles, held, businessUnitMode });
            if (plan.operations.length === 0) return setError(nothingToChange(plan, action, type));
            setPending({ action, plan, held, connection, confirmation: confirmation({ action, connection, businessUnitMode, allBusinessUnits, checkedRoles, hiddenCount, plan }) });
        });
    };

    const apply = ({ action, connection, plan: { operations } }: Pending) => {
        setPending(undefined);
        setResult(undefined);
        void run("write", action === "add" ? "Adding roles" : "Removing roles", "Operation failed", async (job) => {
            const controller = new AbortController();
            cancel.current = controller;
            const start = { completed: 0, total: operations.length, startedAt: Date.now() };
            setProgress(start);
            const log = await applyOperations(operations, {
                checkBeforeWrite: job.verify,
                isValid: job.isValid,
                onProgress: (completed) => setProgress((current) => ({ ...start, completed, stopping: current?.stopping })),
                signal: controller.signal,
            });
            setResult({ summary: summarize(log, action, operations.length, connection.name), when: new Date().toLocaleString(), isOpen: true });
        });
    };

    /** Back to where the user was, once a dialog or the busy screen has let go of the focus. */
    const refocus = () => setTimeout(() => actionButton.current?.focus());

    const closeDialog = () => {
        setPending(undefined);
        setResult((current) => current && { ...current, isOpen: false });
        refocus();
    };

    /**
     * The roles the checked rows hold right now, as read for this confirmation. Not a job, because it
     * needs no connection: a switch must not make a saved file look like a failure.
     */
    const saveBackup = async ({ held, connection }: Pending) => {
        setBusy("Saving...");
        setBusyIn(connection.name);
        setError("");
        try {
            const roleById = new Map(data?.roles.map((role) => [role.id, role]));
            const rows = checkedTargets.map((target) => ({
                type: target.type,
                id: target.id,
                name: target.name,
                roles: [...(held.get(target.id) ?? [])].map((id) => ({ id, name: roleById.get(id)?.name, businessUnit: roleById.get(id)?.businessUnitName })),
            }));
            const path = await window.toolboxAPI.fileSystem.saveFile(`${connection.name} ${type} roles.json`.replace(/[\\/:*?"<>|]/g, "_"), JSON.stringify({ environment: connection.name, url: connection.url, savedAt: new Date().toISOString(), rows }, null, 2));
            setBackup(path ? `Saved to ${path}` : "");
        } catch (cause) {
            setError(`Could not save the current roles: ${message(cause)}`);
        } finally {
            setBusy("");
        }
    };

    const inspect = () => {
        if (checkedTargets.length !== 1) return setError(`Check exactly one ${type} to inspect.`);
        setError("");
        openInInspector(checkedTargets[0]).then((sent) => latestReceived.current(sent)).catch((cause) => setError(message(cause)));
    };

    const idle = Boolean(data) && !busy;
    const notLoaded = connectionChanged ? changedTo(connection) : "Click Load / Refresh.";

    return (
        <FluentProvider theme={theme === "dark" ? webDarkTheme : webLightTheme} className="host">
            <main ref={main}>
                <div className="toolbar">
                    <Button appearance="primary" size="small" disabled={Boolean(busy)} onClick={() => void load()}>
                        Load / Refresh
                    </Button>
                    <Checkbox label="Ignore Agent Teams" title="Hides the teams that Copilot Studio agents create for themselves." checked={ignoreAgentTeams} onChange={(_, state) => setIgnoreAgentTeams(Boolean(state.checked))} />
                    {data && (
                        <span title="Read from the environment. With classic business units every role is shown once, not once per business unit.">Business units: {MODE_LABEL[data.businessUnitMode]}</span>
                    )}
                    <Environment connection={connection} />
                </div>

                {error && (
                    <p className="error" role="alert">
                        {error}
                    </p>
                )}

                {/* The empty lists say it on screen. */}
                {connectionChanged && (
                    <p className="sr-only" role="alert">
                        {notLoaded}
                    </p>
                )}
                {/* A switch closes the confirmation, and with it the place where this is shown otherwise. */}
                {backup && !pending && <p className="notice" role="status">{backup}</p>}
                {notice && data && <p className="notice" role="status">{notice}</p>}
                {data?.businessUnitMode === "modernized" && <p className="hint">The same role is listed once per business unit. The business unit decides whose data it opens.</p>}

                <div className="columns">
                    <section>
                        <div className="strip">
                            <strong>Security roles</strong>
                            <SelectButtons onSelect={() => setCheckedRoleIds(toggled(checkedRoleIds, shownRoles.map((role) => role.id), true))} onDeselect={() => setCheckedRoleIds(NONE)} />
                        </div>
                        <Input size="small" type="search" placeholder="Search..." aria-label="Search roles" value={roleFilter} onChange={(_, state) => setRoleFilter(state.value)} />
                        <SelectionList key={String(isClassic)} label="Security roles" items={shownRoles} columns={isClassic ? CLASSIC_ROLE_COLUMNS : ROLE_COLUMNS} checkedIds={checkedRoleIds} onToggle={(ids, checked) => setCheckedRoleIds(toggled(checkedRoleIds, ids, checked))} empty={data ? "No role matches the search." : notLoaded} />
                    </section>

                    <div className="actions">
                        <Button className="add" disabled={!idle} onClick={(event) => ask("add", event.currentTarget)}>
                            Add roles to {type}(s)
                        </Button>
                        <Button className="remove" disabled={!idle} onClick={(event) => ask("remove", event.currentTarget)}>
                            Remove roles from {type}(s)
                        </Button>
                        <Checkbox
                            label="Also remove copies from other business units"
                            title={isClassic ? "Always on with classic business units, where a row stands for the role in every business unit." : "Only for removing. The confirmation lists the copies it finds."}
                            checked={isClassic || allBusinessUnits}
                            disabled={isClassic}
                            onChange={(_, state) => setAllBusinessUnits(Boolean(state.checked))}
                        />
                        {hiddenCount > 0 && <p className="hidden-rows">{hiddenText(hiddenCount)}</p>}
                    </div>

                    <section>
                        <div className="strip">
                            <TabList size="small" selectedValue={type} disabled={Boolean(busy)} onTabSelect={(_, tab) => setType(tab.value as TargetType)}>
                                <Tab value="team">Teams</Tab>
                                <Tab value="user">Users</Tab>
                            </TabList>
                            <Button size="small" appearance="subtle" disabled={!idle} onClick={inspect}>
                                Inspect in Role Inspector
                            </Button>
                            <SelectButtons onSelect={() => setCheckedTargetIds(toggled(checkedTargetIds, shownTargets.map((target) => target.id), true))} onDeselect={() => setCheckedTargetIds(NONE)} />
                        </div>
                        <Input size="small" type="search" placeholder="Search..." aria-label={`Search ${type}s`} value={targetFilter} onChange={(_, state) => setTargetFilter(state.value)} />
                        <SelectionList label={type === "team" ? "Teams" : "Users"} items={shownTargets} columns={TARGET_COLUMNS[type]} checkedIds={checkedTargetIds} onToggle={(ids, checked) => setCheckedTargetIds(toggled(checkedTargetIds, ids, checked))} empty={data ? `No ${type} matches the search or filter.` : notLoaded} />
                    </section>
                </div>

                <footer>
                    <span>
                        {data
                            ? `Roles: ${shownRoles.length} shown (${roles.length} total, ${checkedRoles.length} checked)   |   ${type === "team" ? "Teams" : "Users"}: ${shownTargets.length} shown (${targets.length} total, ${checkedTargets.length} checked)`
                            : "Adds and removes security roles on teams and users."}
                    </span>
                    {result && (
                        <Button
                            size="small"
                            onClick={(event) => {
                                actionButton.current = event.currentTarget;
                                setResult({ ...result, isOpen: true });
                            }}
                        >
                            Last result
                        </Button>
                    )}
                </footer>
            </main>

            {busy && (
                <div className="busy" role="status">
                    {progress ? (
                        <div className="progress">
                            <strong>{busy}</strong>
                            <BusyIn name={busyIn ?? connection?.name} />
                            {waitingText && <p>{waitingText}</p>}
                            <ProgressBar aria-label={busy} value={progress.completed} max={progress.total} />
                            <p>
                                {progress.completed} of {progress.total}
                                {progress.completed > 0 && progress.completed < progress.total && `, about ${timeLeft(progress)} left`}
                            </p>
                            <Button
                                autoFocus
                                disabledFocusable={progress.stopping}
                                onClick={() => {
                                    cancel.current?.abort();
                                    setProgress({ ...progress, stopping: true });
                                }}
                            >
                                {progress.stopping ? "Stopping..." : "Stop after this change"}
                            </Button>
                        </div>
                    ) : (
                        <div className="progress">
                            <Spinner label={busy} />
                            <BusyIn name={busyIn ?? connection?.name} />
                            {session.canCancel && (
                                <Button
                                    onClick={() => {
                                        session.cancel();
                                        refocus();
                                    }}
                                >
                                    Cancel
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Mounted only while needed, so a closing dialog never shows up empty. */}
            {pending && !connectionChanged && (
                <Dialog open onOpenChange={closeDialog}>
                    <DialogSurface>
                        <DialogBody>
                            <DialogTitle>{pending.confirmation.title}</DialogTitle>
                            <DialogContent className="details" tabIndex={0} role="region" aria-label="What will change">
                                <ChangeTarget connection={pending.connection} />
                                {pending.confirmation.warnings.map((warning) => (
                                    <p className="warning" key={warning}>
                                        <strong>Warning:</strong> {warning}
                                    </p>
                                ))}
                                <Lines lines={pending.confirmation.notes} />
                                <strong>Changes:</strong>
                                <Lines lines={pending.confirmation.changes} />
                            </DialogContent>
                            {(backup || error) && <p role="status">{error || backup}</p>}
                            <DialogActions>
                                <Button className="first" disabled={Boolean(busy)} onClick={() => void saveBackup(pending)}>
                                    Save current roles
                                </Button>
                                <Button ref={focusFirst} onClick={closeDialog}>
                                    Cancel
                                </Button>
                                <Button appearance="primary" className={pending.action === "add" ? undefined : "danger"} disabled={Boolean(busy)} onClick={() => apply(pending)}>
                                    {pending.action === "add" ? "Add roles" : "Remove roles"}
                                </Button>
                            </DialogActions>
                        </DialogBody>
                    </DialogSurface>
                </Dialog>
            )}

            {/* Rows checked earlier count too, even if the search hides them, so they are never mixed with these. */}
            {offer && !isRefused && hasChecked && (
                <Dialog open onOpenChange={() => setTakeOver(undefined)}>
                    <DialogSurface>
                        <DialogBody>
                            <DialogTitle>
                                Replace what is checked now with {countOf(offer.rows.length, "role")} of {offer.from}?
                            </DialogTitle>
                            <DialogContent className="details" tabIndex={0} role="region" aria-label="Roles to take over">
                                <ChangeTarget connection={data!.connection} />
                                <p>All rows that are checked now, also hidden ones, are unchecked.</p>
                                {offer.missing > 0 && <p>{notFound(offer.missing)}</p>}
                                <strong>Roles:</strong>
                                <Lines lines={offer.rows.map((role) => (isClassic ? role.name : `${role.name} (${role.businessUnitName})`))} />
                            </DialogContent>
                            <DialogActions>
                                <Button ref={focusFirst} onClick={() => setTakeOver(undefined)}>
                                    Cancel
                                </Button>
                                <Button appearance="primary" onClick={() => accept(offer)}>
                                    Replace
                                </Button>
                            </DialogActions>
                        </DialogBody>
                    </DialogSurface>
                </Dialog>
            )}

            {result?.isOpen && <ResultDialog summary={result.summary} when={result.when} onClose={closeDialog} />}
        </FluentProvider>
    );
}

function SelectButtons({ onSelect, onDeselect }: { onSelect: () => void; onDeselect: () => void }) {
    return (
        <span className="select">
            <Button size="small" appearance="subtle" title="Checks the rows shown." onClick={onSelect}>
                Select all
            </Button>
            <Button size="small" appearance="subtle" title="Also clears rows the search hides." onClick={onDeselect}>
                Deselect all
            </Button>
        </span>
    );
}

function BusyIn({ name }: { name?: string }) {
    return <p>Environment: {name ?? "not connected"}</p>;
}
