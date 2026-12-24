import { useEffect, useMemo, useRef, useState } from "react";
import { applyOperations, loadHeldRoles, loadRoleData } from "./data/dataverse";
import { message } from "./data/query";
import { indexRoles, planChanges, roleItems, targetItems, toRows, withWritten, type Plan } from "./domain/assignments";
import type { JobKind } from "./domain/session";
import type { SheetRules } from "./domain/sheet";
import { parseTakeOver, rowsFor, type TakeOver } from "./domain/takeOver";
import type { BusinessUnitMode, HeldRoles, RoleData, Target } from "./domain/types";
import { ApplyButton, Busy, DialogFrame, Header, Message, Notes, Review, type Tone } from "./ui/Frame";
import { openInInspector } from "./ui/inspector";
import { leftOut, question, summarize, type Question } from "./ui/messages";
import { plural, rebase, tally, type Item, type Rules } from "./ui/rules";
import { Mirror, type MirrorProps, type Tab } from "./ui/Mirror";
import { ResultDialog, ResultLine, type Result } from "./ui/Result";
import { Cancelled, CHANGED, changedTo, useConnection, useSession, useTheme, useWaitingText, type Connection, type Job } from "./ui/useHost";
import { useSheet } from "./ui/useSheet";
import { assignerWords } from "./ui/words";

interface Data extends RoleData {
    connection: Connection;
}

interface Pending {
    connection: Connection;
    plan: Plan;
    /** What the changed teams and users hold, read for this question. */
    held: HeldRoles;
    question: Question;
}

interface Progress {
    completed: number;
    total: number;
    startedAt: number;
    items: string[];
    stopping?: boolean;
}

const SHEET: SheetRules<Data> = {
    rowsOf: ({ held, roles }) => toRows(held, indexRoles(roles)),
    idsOf: ({ teams, users, roles }) => [...teams, ...users].map(({ id }) => id).concat(roles.map(({ rootRoleId }) => rootRoleId)),
    // A role from another business unit is no plan any more once the environment has classic ones.
    isSame: (left, right) => left.connection.id === right.connection.id && left.connection.url === right.connection.url && left.businessUnitMode === right.businessUnitMode,
    rebase,
};
const MODE_LABEL: Record<BusinessUnitMode, string> = { modernized: "modernized", classic: "classic", unknown: "could not be read" };
const notFound = (missing: number) => (missing === 1 ? "1 more role was sent, but not found here. Click Load / Refresh if it is new." : `${missing.toLocaleString()} more roles were sent, but not found here. Click Load / Refresh if they are new.`);
const timeLeft = ({ completed, total, startedAt }: Progress) => {
    const seconds = Math.ceil(((Date.now() - startedAt) / completed) * (total - completed) / 1000);
    return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`;
};
/** To the sentence, once a dialog has let go of the focus. */
const focusSentence = () => setTimeout(() => document.getElementById("say")?.focus());

export default function App() {
    useTheme();
    const [ignoreAgentTeams, setIgnoreAgentTeams] = useState(true);
    const [busy, setBusy] = useState("");
    const [progress, setProgress] = useState<Progress>();
    const [problem, setProblem] = useState<{ text: string; tone: Tone; key: number }>();
    /** Every call is a new message, so that the same sentence is announced again. */
    const say = (text: string, tone: Tone = "error") => setProblem((current) => (text ? { text, tone, key: (current?.key ?? 0) + 1 } : undefined));
    /** The latest result, and whether it is on screen. It can be opened again until the next change or switch. */
    const [result, setResult] = useState<Result>();
    /** Roles the Role Inspector has sent. They wait until the lists are there and nothing else is going on. */
    const [takeOver, setTakeOver] = useState<TakeOver>();
    const [opening, setOpening] = useState<MirrorProps["opening"]>();
    /** The business units that the sent roles are from, by role. */
    const [sentFrom, setSentFrom] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
    const cancel = useRef<AbortController>();
    const session = useSession();
    const connectionChanged = session.phase === "stale";
    const connection = useConnection(session.phase);
    const { data, draft, question: pending, send } = useSheet<Data, Pending>(SHEET, connectionChanged);
    /** The environment that what runs right now is about. A load has none until it has asked. */
    const [busyIn, setBusyIn] = useState<string>();
    const waitingText = useWaitingText({ isWriting: Boolean(progress), isSwitched: session.isSwitchedWrite, isStopping: Boolean(progress?.stopping), progress: progress?.completed });

    const isClassic = data?.businessUnitMode === "classic";
    const index = useMemo(() => indexRoles(data?.roles ?? []), [data?.roles]);
    const saved = useMemo(() => toRows(data?.held ?? new Map(), index), [data?.held, index]);
    const roles = useMemo(() => roleItems(data?.roles ?? []), [data?.roles]);
    const teams = useMemo(() => targetItems(data?.teams ?? [], data?.members), [data?.teams, data?.members]);
    const users = useMemo(() => targetItems(data?.users ?? []), [data?.users]);
    const targets = useMemo(() => new Map([...(data?.teams ?? []), ...(data?.users ?? [])].map((target) => [target.id, target])), [data?.teams, data?.users]);
    const businessUnits = useMemo(() => new Map((data?.roles ?? []).map((role) => [role.businessUnitId, role.businessUnitName])), [data?.roles]);
    // A team with changes stays, so that nothing is written that is not on screen.
    const shownTeams = useMemo(() => teams.filter((team) => !(ignoreAgentTeams && targets.get(team.id)!.isAgentTeam && !draft.has(team.id))), [teams, targets, ignoreAgentTeams, draft]);

    const tabs = useMemo((): Tab[] => {
        const unit = { header: "Business unit", width: "150px", value: (item: Item) => item.group ?? "" };
        const people = { header: "People", width: "78px", value: (item: Item) => item.people ?? 0 };
        return [
            { id: "teams", label: "Teams", one: "team", items: shownTeams, filter: "All business units", columns: [...(data?.members ? [people] : []), unit] },
            { id: "users", label: "Users", one: "user", items: users, filter: "All business units", columns: [unit] },
        ];
    }, [shownTeams, users, targets, data?.members]);

    const ownPart = (who: { id: string }, role: { id: string }) => {
        const own = targets.get(who.id)!.businessUnitId;
        return [isClassic || index.copyIn(role.id, own) ? own : index.copiesOf(role.id)[0].businessUnitId];
    };
    const rules = useMemo(
        (): Rules => ({
            fresh: ownPart,
            // From the business unit that the Role Inspector has sent it from. Not in fresh: "Same roles as..." compares with that
            // to find out who has a role from the own business unit.
            tick: (row, before, role, isOn, who) => {
                const next = new Map(row);
                if (!isOn) next.delete(role.id);
                else if (!next.has(role.id)) next.set(role.id, before.get(role.id) ?? ((!isClassic && sentFrom.get(role.id)) || ownPart(who, role)));
                return next;
            },
        }),
        [targets, index, isClassic, sentFrom],
    );
    const parts = useMemo(
        (): MirrorProps["parts"] =>
            // With classic business units it always comes from the own one.
            isClassic
                ? undefined
                : {
                      title: "Role from business unit",
                      headers: { who: "Gets it from", what: "From business unit" },
                      options: (_, role) => index.copiesOf(role.id).map((copy) => ({ id: copy.businessUnitId, name: copy.businessUnitName })).sort((left, right) => left.name.localeCompare(right.name)),
                      nameOf: (id) => businessUnits.get(id) ?? "",
                  },
        [isClassic, index, businessUnits],
    );

    // A result still counts while it is on screen.
    useEffect(() => {
        if (!connectionChanged) return;
        setResult((current) => (current?.isOpen ? current : undefined));
    }, [connectionChanged]);

    /** Runs one job of the session machine. What the job read may only be used after job.verify. */
    const run = async (kind: JobKind, label: string, title: string, work: (job: Job, progress: (text: string) => void) => Promise<void>) => {
        const job = session.start(kind);
        if (!job) return connectionChanged ? say(CHANGED, "warning") : undefined;
        setBusy(label);
        setBusyIn(kind === "load" ? undefined : data?.connection.name);
        say("");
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
            if (!(cause instanceof Cancelled)) say(`${title}: ${message(cause)}`);
        } finally {
            job.end(done);
            setBusy("");
            setProgress(undefined);
        }
    };

    const load = () =>
        run("load", "Loading teams, users and security roles...", "Load failed", async (job, progress) => {
            const connection = await job.connect();
            const next = await loadRoleData(progress);
            await job.verify();
            const after = { ...next, connection };
            send({ type: "loaded", data: after });
            setSentFrom(new Map());
            if (!data || !SHEET.isSame(data, after)) setOpening(undefined);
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

    /** Only picks the roles. Who gets them stays with the user. */
    useEffect(() => {
        if (!takeOver || !data || busy || pending || result?.isOpen) return;
        setTakeOver(undefined);
        const owner = targets.get(takeOver.id);
        const from = owner?.name ?? `a ${takeOver.type} that is not in the list`;
        if (takeOver.url !== data.connection.url) return say(`No roles taken over: they are from ${takeOver.url}, and this tool is connected to ${data.connection.name}.`);
        const { rows, missing } = rowsFor(takeOver.roleIds, data.roles, isClassic);
        if (!rows.length) return say(`No roles taken over: none of the roles of ${from} was found here.`);
        const units = new Map<string, string[]>();
        // What the other one has from its own business unit, the next one gets from its own too.
        for (const role of rows) if (role.businessUnitId !== owner?.businessUnitId) units.set(role.rootRoleId, [...(units.get(role.rootRoleId) ?? []), role.businessUnitId]);
        setSentFrom(units);
        const ids = [...new Set(rows.map((role) => role.rootRoleId))];
        setOpening((current) => ({ side: "what", ids, tab: `${takeOver.type}s`, key: `${Number(current?.key ?? 0) + 1}` }));
        const [is, them] = ids.length === 1 ? ["is", "it"] : ["are", "them"];
        say(`${plural(ids.length, "role")} of ${from} ${is} picked. Nothing was changed. Now tick who should get ${them}.${missing ? ` ${notFound(missing)}` : ""}`, "info");
    }, [takeOver, data, busy, pending, result]);

    /** Reads what the changed teams and users hold right now, then shows every change. */
    const review = () => {
        if (!data) return;
        void run("read", "Reading current roles...", "Could not prepare the change", async (job, progress) => {
            await job.verify();
            const changed = [...draft.keys()].map((id) => targets.get(id)!);
            const held: HeldRoles = new Map();
            for (const type of ["team", "user"] as const) {
                const ids = changed.filter((target) => target.type === type).map((target) => target.id);
                const onProgress = (done: number) => progress(`Reading current roles... ${done.toLocaleString()} of ${plural(ids.length, type)}`);
                if (ids.length) for (const [id, roles] of await loadHeldRoles(type, ids, onProgress)) held.set(id, roles);
            }
            await job.verify();
            const now = { ...data, held: new Map([...data.held, ...held]) };
            const rows = toRows(now.held, index);
            const { draft: wanted } = send({ type: "read", data: now });
            const plan = planChanges({ saved: rows, draft: wanted, targets: changed, held, index, mode: data.businessUnitMode });
            if (!plan.operations.length) return say(["Nothing to change.", ...(wanted.size ? leftOut(plan) : ["Somebody else has made these changes already."])].join(" "), "info");
            const who = [...teams, ...users].filter((item) => wanted.has(item.id));
            const asked = question({ plan, who, saved: rows, nameOf: (id) => index.copiesOf(id)[0].name, mode: data.businessUnitMode });
            send({ type: "asked", question: { connection: data.connection, plan, held, question: asked } });
        });
    };

    const apply = ({ connection, plan: { operations } }: Pending) => {
        send({ type: "closed" });
        setResult(undefined);
        void run("write", "Applying", "Operation failed", async (job) => {
            const controller = new AbortController();
            cancel.current = controller;
            const start = { completed: 0, total: operations.length, startedAt: Date.now(), items: operations.map(({ target, role }) => `${target.name}, ${role.name}`) };
            setProgress(start);
            const log = await applyOperations(operations, {
                checkBeforeWrite: job.verify,
                isValid: job.isValid,
                onProgress: (completed) => setProgress((current) => ({ ...start, completed, stopping: current?.stopping })),
                signal: controller.signal,
            });
            // What failed or was not attempted stays as a change to review.
            send({ type: "read", data: { ...data!, held: withWritten(data!.held, log.results.filter((one) => !one.error).map((one) => one.operation)) } });
            const summary = summarize(log, operations.length);
            // One line is enough when everything went well.
            setResult({ summary, connection, when: new Date().toLocaleString(), isOpen: summary.tone !== "done" });
            focusSentence();
        });
    };

    /**
     * The roles the changed teams and users hold right now, as read for this question. Not a job, because it
     * needs no connection: a switch must not make a saved file look like a failure.
     */
    const saveBackup = async ({ held, connection }: Pending) => {
        const rows = [...held].map(([id, roleIds]) => {
            const { type, name } = targets.get(id) as Target;
            return { type, id, name, roles: [...roleIds].map((roleId) => ({ id: roleId, name: index.byId.get(roleId)?.name, businessUnit: index.byId.get(roleId)?.businessUnitName })) };
        });
        try {
            const path = await window.toolboxAPI.fileSystem.saveFile(`${connection.name} roles.json`.replace(/[\\/:*?"<>|]/g, "_"), JSON.stringify({ environment: connection.name, url: connection.url, savedAt: new Date().toISOString(), rows }, null, 2));
            if (path) say(`Saved to ${path}`, "done");
        } catch (cause) {
            say(`Could not save the current roles: ${message(cause)}`);
        }
    };

    const inspect = (id: string) => {
        say("");
        openInInspector(targets.get(id)!).then((sent) => latestReceived.current(sent)).catch((cause) => say(message(cause)));
    };
    const close = () => {
        send({ type: "closed" });
        say("");
    };

    return (
        <div className="mirror">
            <Header title="Modernized BU Security Role Assigner" connection={connection} isEmpty={!data} onLoad={() => void load()}>
                {data && (
                    <>
                        <span className="muted" title={isClassic ? "A team or user can only have roles from its own business unit." : "A team or user can have the same role from several business units. The business unit decides whose data it opens."}>
                            Business units: {MODE_LABEL[data.businessUnitMode]}
                        </span>
                        <label className="check" title="Hides the teams that Copilot Studio agents create for themselves.">
                            <input type="checkbox" checked={ignoreAgentTeams} onChange={(event) => setIgnoreAgentTeams(event.target.checked)} />
                            Ignore agent teams
                        </label>
                    </>
                )}
            </Header>
            <main>
                <Mirror
                    key={data ? data.connection.id : ""}
                    what={{ label: "Roles", one: "role", items: roles }}
                    tabs={tabs}
                    saved={saved}
                    draft={draft}
                    onDraft={(next) => {
                        send({ type: "edited", draft: next });
                        say("");
                    }}
                    rules={rules}
                    words={assignerWords}
                    parts={parts}
                    copyLabel="Same roles as…"
                    actions={(side, picked) =>
                        side === "who" &&
                        picked.length === 1 && (
                            <button type="button" className="btn" title={`Opens the Role Inspector for ${tally(picked)}.`} onClick={() => inspect(picked[0].id)}>
                                Inspect
                            </button>
                        )
                    }
                    opening={opening}
                    onReview={review}
                    blank={
                        !data && (
                            <>
                                <h2>{connectionChanged ? "The connection changed" : "Nothing loaded yet"}</h2>
                                <p role={connectionChanged ? "alert" : undefined}>{connectionChanged ? changedTo(connection) : "Click Load / Refresh to read the teams, users and security roles. Loading changes nothing."}</p>
                            </>
                        )
                    }
                >
                    {problem && !pending && (
                        <Message tone={problem.tone} key={problem.key}>
                            {problem.text}
                        </Message>
                    )}
                    {result && !result.isOpen && !problem && <ResultLine result={result} onShow={() => setResult({ ...result, isOpen: true })} />}
                </Mirror>
            </main>

            {busy && (
                <Busy
                    label={busy}
                    environment={busyIn ?? connection?.name}
                    note={waitingText}
                    progress={progress && { ...progress, item: progress.items[progress.completed], left: progress.completed > 0 && progress.completed < progress.total ? timeLeft(progress) : undefined }}
                    action={
                        progress
                            ? {
                                  label: progress.stopping ? "Stopping..." : "Stop after this change",
                                  isWaiting: progress.stopping,
                                  onClick: () => {
                                      cancel.current?.abort();
                                      setProgress({ ...progress, stopping: true });
                                  },
                              }
                            : session.canCancel
                              ? { label: "Cancel", onClick: session.cancel }
                              : undefined
                    }
                />
            )}

            {pending && (
                <DialogFrame
                    title={pending.question.title}
                    text={pending.question.text}
                    connection={pending.connection}
                    label="All changes"
                    status={problem?.text}
                    onClose={close}
                    buttons={
                        <>
                            <button type="button" className="btn start" onClick={() => void saveBackup(pending)}>
                                Save current roles
                            </button>
                            <button type="button" className="btn" onClick={close}>
                                Back
                            </button>
                            <ApplyButton connection={pending.connection} onClick={() => apply(pending)} />
                        </>
                    }
                >
                    <Notes warnings={pending.question.warnings} notes={pending.question.notes} />
                    <Review list={pending.question.changes} />
                </DialogFrame>
            )}

            {result?.isOpen && (
                <ResultDialog
                    result={result}
                    onClose={() => {
                        setResult({ ...result, isOpen: false });
                        focusSentence();
                    }}
                />
            )}
        </div>
    );
}
