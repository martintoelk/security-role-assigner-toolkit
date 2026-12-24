import { Button, Checkbox, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, FluentProvider, Input, ProgressBar, Spinner, Tab, TabList, webDarkTheme, webLightTheme } from "@fluentui/react-components";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { applyOperations, loadHeldRoles, loadRoleData } from "./data/dataverse";
import { message } from "./data/query";
import { planChanges, type Plan } from "./domain/plan";
import { onePerRole, type BusinessUnitMode, type ChangeAction, type HeldRoles, type RoleData, type SecurityRole, type Target, type TargetType } from "./domain/types";
import { openInInspector } from "./ui/inspector";
import { confirmation, nothingToChange, summarize, type Confirmation, type Summary } from "./ui/messages";
import { SelectionList, type Column } from "./ui/SelectionList";
import type { JobKind } from "./domain/session";
import { Cancelled, CHANGED, useSession, useTheme, useWaitingText, type Connection, type Job } from "./ui/useHost";

interface Data extends RoleData {
    connection: Connection;
}

interface Pending {
    action: ChangeAction;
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
const MODE_LABEL: Record<BusinessUnitMode, string> = { modernized: "Modernized BU", classic: "Classic BU", unknown: "Unknown BU mode" };

const ROLE_COLUMNS: Column<SecurityRole>[] = [
    { header: "Security Role", width: "1.4fr", value: (role) => role.name },
    { header: "Business Unit", width: "1fr", value: (role) => role.businessUnitName },
];
const CLASSIC_ROLE_COLUMNS = ROLE_COLUMNS.slice(0, 1);
const TARGET_COLUMNS: Record<TargetType, Column<Target>[]> = {
    team: [
        { header: "Team", width: "1.4fr", value: (team) => team.name },
        { header: "Business Unit", width: "1fr", value: (team) => team.businessUnitName },
        { header: "Type", width: "0.7fr", value: (team) => team.teamType },
    ],
    user: [
        { header: "User", width: "1.4fr", value: (user) => user.name },
        { header: "Business Unit", width: "1fr", value: (user) => user.businessUnitName },
        { header: "Disabled", width: "0.7fr", value: (user) => (user.isDisabled ? "Yes" : "") },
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
const timeLeft = ({ completed, total, startedAt }: Progress) => {
    const seconds = Math.ceil(((Date.now() - startedAt) / completed) * (total - completed) / 1000);
    return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`;
};

export default function App() {
    const theme = useTheme();
    const [data, setData] = useState<Data>();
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
    const [summary, setSummary] = useState<Summary>();
    const [backup, setBackup] = useState("");
    const cancel = useRef<AbortController>();
    const main = useRef<HTMLElement>(null);
    const actionButton = useRef<HTMLButtonElement | null>(null);
    const session = useSession();
    const connectionChanged = session.phase === "stale";
    const waitingText = useWaitingText({ isWriting: Boolean(progress), isSwitched: session.isSwitchedWrite, isStopping: Boolean(progress?.stopping), progress: progress?.completed });

    const isClassic = data?.businessUnitMode === "classic";
    const roles = useMemo(() => (data ? (isClassic ? onePerRole(data.roles) : data.roles) : []), [data, isClassic]);
    const targets = useMemo(() => (data ? (type === "user" ? data.users : data.teams.filter((team) => !(ignoreAgentTeams && team.isAgentTeam))) : []), [data, type, ignoreAgentTeams]);
    const shownRoles = useMemo(() => roles.filter((role) => matches(roleFilter, role.name, isClassic ? "" : role.businessUnitName)), [roles, isClassic, roleFilter]);
    const shownTargets = useMemo(() => targets.filter((target) => matches(targetFilter, target.name, target.businessUnitName)), [targets, targetFilter]);
    const checkedRoles = useMemo(() => roles.filter((role) => checkedRoleIds.has(role.id)), [roles, checkedRoleIds]);
    // Only the list on screen counts: users checked earlier never join a change to teams.
    const checkedTargets = useMemo(() => targets.filter((target) => checkedTargetIds.has(target.id)), [targets, checkedTargetIds]);

    // Keeps the keyboard out of the page while something runs, not only the mouse.
    useLayoutEffect(() => {
        if (main.current) main.current.inert = Boolean(busy);
    }, [busy]);

    /** Runs one job of the session machine. What the job read may only be used after job.verify. */
    const run = async (kind: JobKind, label: string, title: string, work: (job: Job, progress: (text: string) => void) => Promise<void>) => {
        const job = session.start(kind);
        if (!job) return connectionChanged ? setError(CHANGED) : undefined;
        setBusy(label);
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
            setData({ ...loaded, connection });
            setCheckedRoleIds(NONE);
            setCheckedTargetIds(NONE);
        });

    /** Reads what the checked rows hold right now, then shows every change for confirmation. */
    const ask = (action: ChangeAction, button: HTMLButtonElement) => {
        if (!data) return;
        actionButton.current = button;
        setBackup("");
        if (checkedTargets.length === 0 || checkedRoles.length === 0) return setError(`Check at least one ${type} and one role.`);
        void run("read", "Reading current roles...", "Could not prepare the change", async (job, progress) => {
            await job.verify();
            const onProgress = (done: number) => progress(`Reading current roles... ${done.toLocaleString()} of ${checkedTargets.length.toLocaleString()} ${type}s`);
            const held = await loadHeldRoles(type, checkedTargets.map((target) => target.id), onProgress);
            await job.verify();
            const { businessUnitMode, connection, roles: allRoles } = data;
            const plan = planChanges({ action, allBusinessUnits, targets: checkedTargets, checkedRoles, allRoles, held, businessUnitMode });
            if (plan.operations.length === 0) return setError(nothingToChange(plan, action, type));
            const shownIds = new Set([...shownRoles, ...shownTargets].map((row) => row.id));
            const hiddenCount = [...checkedRoles, ...checkedTargets].filter((row) => !shownIds.has(row.id)).length;
            setPending({ action, plan, held, confirmation: confirmation({ action, connection, businessUnitMode, allBusinessUnits, targets: checkedTargets, checkedRoles, hiddenCount, plan }) });
        });
    };

    const apply = ({ action, plan: { operations } }: Pending) => {
        setPending(undefined);
        void run("write", "Changing roles...", "Operation failed", async (job) => {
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
            setSummary(summarize(log, action, operations.length));
        });
    };

    /** Back to where the user was, once a dialog or the busy screen has let go of the focus. */
    const refocus = () => setTimeout(() => actionButton.current?.focus());

    const closeDialog = () => {
        setPending(undefined);
        setSummary(undefined);
        refocus();
    };

    /**
     * The roles the checked rows hold right now, as read for this confirmation. Not a job, because it
     * needs no connection: a switch must not make a saved file look like a failure.
     */
    const saveBackup = async ({ held }: Pending) => {
        setBusy("Saving...");
        setError("");
        try {
            const roleById = new Map(data?.roles.map((role) => [role.id, role]));
            const rows = checkedTargets.map((target) => ({
                type: target.type,
                id: target.id,
                name: target.name,
                roles: [...(held.get(target.id) ?? [])].map((id) => ({ id, name: roleById.get(id)?.name, businessUnit: roleById.get(id)?.businessUnitName })),
            }));
            const path = await window.toolboxAPI.fileSystem.saveFile(`${data?.connection.name ?? "environment"} ${type} roles.json`.replace(/[\\/:*?"<>|]/g, "_"), JSON.stringify({ environment: data?.connection.name, url: data?.connection.url, savedAt: new Date().toISOString(), rows }, null, 2));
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
        openInInspector(checkedTargets[0]).catch((cause) => setError(message(cause)));
    };

    const idle = Boolean(data) && !busy && !connectionChanged;

    return (
        <FluentProvider theme={theme === "dark" ? webDarkTheme : webLightTheme} className="host" style={{ colorScheme: theme }}>
            <main ref={main}>
                <div className="toolbar">
                    <Button appearance="primary" size="small" disabled={Boolean(busy)} onClick={() => void load()}>
                        Load / Refresh
                    </Button>
                    <Checkbox label="Ignore Agent Teams" title="Hides the teams that Copilot Studio agents create for themselves." checked={ignoreAgentTeams} onChange={(_, state) => setIgnoreAgentTeams(Boolean(state.checked))} />
                    {data && (
                        <span className="environment" title={data.connection.url}>
                            {data.connection.name}
                        </span>
                    )}
                </div>

                {error && (
                    <p className="error" role="alert">
                        {error}
                    </p>
                )}

                {connectionChanged && (
                    <p className="warning" role="alert">
                        The connection has changed. These rows are from {data?.connection.name}. Click Load / Refresh.
                    </p>
                )}

                <div className="columns">
                    <section>
                        <div className="strip">
                            <strong>Security roles</strong>
                            <span className="mode" title="Read from the environment. In classic mode every role is shown once, not once per business unit.">
                                {data && `Mode: ${MODE_LABEL[data.businessUnitMode]}`}
                            </span>
                            <SelectButtons onSelect={() => setCheckedRoleIds(toggled(checkedRoleIds, shownRoles.map((role) => role.id), true))} onDeselect={() => setCheckedRoleIds(NONE)} />
                        </div>
                        <Input size="small" type="search" placeholder="Search..." aria-label="Search roles" value={roleFilter} onChange={(_, state) => setRoleFilter(state.value)} />
                        <SelectionList key={String(isClassic)} label="Security roles" items={shownRoles} columns={isClassic ? CLASSIC_ROLE_COLUMNS : ROLE_COLUMNS} checkedIds={checkedRoleIds} onToggle={(ids, checked) => setCheckedRoleIds(toggled(checkedRoleIds, ids, checked))} empty={data ? "No role matches the search." : "Click Load / Refresh."} />
                    </section>

                    <div className="actions">
                        <Button className="add" disabled={!idle} onClick={(event) => ask("add", event.currentTarget)}>
                            Add roles to {type}(s)
                        </Button>
                        <Button className="remove" disabled={!idle} onClick={(event) => ask("remove", event.currentTarget)}>
                            Remove roles from {type}(s)
                        </Button>
                        <Checkbox
                            label="Remove from all BUs"
                            title={isClassic ? "Always on in classic mode, where a row stands for the role in every business unit." : "Remove only: also removes the copies of the checked role(s) from other business units."}
                            checked={isClassic || allBusinessUnits}
                            disabled={isClassic}
                            onChange={(_, state) => setAllBusinessUnits(Boolean(state.checked))}
                        />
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
                        <SelectionList label={type === "team" ? "Teams" : "Users"} items={shownTargets} columns={TARGET_COLUMNS[type]} checkedIds={checkedTargetIds} onToggle={(ids, checked) => setCheckedTargetIds(toggled(checkedTargetIds, ids, checked))} empty={data ? `No ${type} matches the search or filter.` : "Click Load / Refresh."} />
                    </section>
                </div>

                <footer>
                    {data
                        ? `Roles: ${shownRoles.length} shown (${roles.length} total, ${checkedRoles.length} checked)   |   ${type === "team" ? "Teams" : "Users"}: ${shownTargets.length} shown (${targets.length} total, ${checkedTargets.length} checked)`
                        : "Click Load / Refresh to read the connected environment."}
                </footer>
            </main>

            {busy && (
                <div className="busy" role="status">
                    {progress ? (
                        <div className="progress">
                            <strong>Changing roles</strong>
                            {waitingText && <p>{waitingText}</p>}
                            <ProgressBar value={progress.completed} max={progress.total} />
                            <p>
                                {progress.completed} of {progress.total}
                                {progress.completed > 0 && progress.completed < progress.total && `, about ${timeLeft(progress)} left`}
                            </p>
                            <Button
                                disabled={progress.stopping}
                                onClick={() => {
                                    cancel.current?.abort();
                                    setProgress({ ...progress, stopping: true });
                                }}
                            >
                                {progress.stopping ? "Stopping..." : "Cancel remaining changes"}
                            </Button>
                        </div>
                    ) : (
                        <div className="progress">
                            <Spinner label={busy} />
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
            {pending && (
                <Dialog open onOpenChange={closeDialog}>
                    <DialogSurface>
                        <DialogBody>
                            <DialogTitle>{pending.confirmation.title}</DialogTitle>
                            <DialogContent className="details">
                                <p className={data?.connection.environment === "Production" ? "target production" : "target"}>
                                    Environment: <strong>{pending.confirmation.environment}</strong>
                                </p>
                                <Lines lines={pending.confirmation.notes} />
                                <strong>Changes:</strong>
                                <Lines lines={pending.confirmation.changes} />
                            </DialogContent>
                            {(backup || error) && <p role="status">{error || backup}</p>}
                            <DialogActions>
                                <Button className="first" disabled={Boolean(busy)} onClick={() => void saveBackup(pending)}>
                                    Save current roles
                                </Button>
                                <Button onClick={closeDialog}>Cancel</Button>
                                <Button appearance="primary" className={pending.action === "add" ? undefined : "danger"} disabled={Boolean(busy)} onClick={() => apply(pending)}>
                                    {pending.action === "add" ? "Assign roles" : "Remove roles"}
                                </Button>
                            </DialogActions>
                        </DialogBody>
                    </DialogSurface>
                </Dialog>
            )}

            {/* An alert without onOpenChange, so that neither Escape nor a click beside it can throw the result away. */}
            {summary && (
                <Dialog open modalType="alert">
                    <DialogSurface>
                        <DialogBody>
                            <DialogTitle>{summary.hasWarnings ? "Done, with warnings" : "Done"}</DialogTitle>
                            <DialogContent className="details">
                                <p>{summary.title}</p>
                                {summary.sections.map((section) => (
                                    <div key={section.title}>
                                        <strong>{section.title}:</strong>
                                        <Lines lines={section.lines} />
                                    </div>
                                ))}
                            </DialogContent>
                            <DialogActions>
                                <Button appearance="primary" onClick={closeDialog}>
                                    Close
                                </Button>
                            </DialogActions>
                        </DialogBody>
                    </DialogSurface>
                </Dialog>
            )}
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

function Lines({ lines }: { lines: string[] }) {
    return (
        <ul>
            {lines.map((line, index) => (
                <li key={index}>{line}</li>
            ))}
        </ul>
    );
}
