/**
 * Which connection the rows belong to, and what is running. A plain state machine, so that every
 * order of events can be tested (tests/session.test.ts):
 *
 *   empty --load ends well--> ready --connection switched--> stale --load ends well--> ready
 *
 * - load, read and write exclude each other. Only a load may start while the rows are missing or stale.
 * - detail reads one record. Any newer job replaces it, and its late answer is dropped.
 * - A load that finds another connection than that of the rows marks them as stale, even if it then fails.
 * - The user can cancel anything but a write. That is an "end" like any other.
 * - A switch ends the running job at once, so that a request the host never answers can't lock the
 *   tool. What still arrives for that job is dropped. Switching back does not make it valid again: by
 *   then it may have read from both environments.
 * - Only a write stays, as an invalid job that may not write again: its last request may still arrive,
 *   and nothing else may run until that is known.
 */
export type Phase = "empty" | "ready" | "stale";
export type JobKind = "load" | "read" | "write" | "detail";

export interface Session {
    readonly phase: Phase;
    /** Number of the newest job. */
    readonly ticket: number;
    readonly job?: { readonly kind: JobKind; readonly valid: boolean };
}

export type SessionEvent =
    | { type: "start"; kind: JobKind }
    | { type: "switched" }
    /** A load found out that the rows are from another connection. */
    | { type: "outdated" }
    /** done: the job brought everything it was meant to. */
    | { type: "end"; ticket: number; done: boolean };

export const EMPTY: Session = { phase: "empty", ticket: 0 };

export const mayStart = ({ phase, job }: Session, kind: JobKind): boolean => (!job || job.kind === "detail") && (kind === "load" || phase === "ready");

/** Whether this job may still write, or show what it read. */
export const isValid = ({ job, ticket }: Session, asking: number): boolean => Boolean(job?.valid) && asking === ticket;

export function step(session: Session, event: SessionEvent): Session {
    const { phase, ticket, job } = session;
    switch (event.type) {
        case "start":
            return mayStart(session, event.kind) ? { phase, ticket: ticket + 1, job: { kind: event.kind, valid: true } } : session;
        case "switched":
            return { phase: phase === "empty" ? "empty" : "stale", ticket, job: job?.kind === "write" ? { ...job, valid: false } : undefined };
        case "outdated":
            return job?.kind === "load" && phase === "ready" ? { ...session, phase: "stale" } : session;
        case "end":
            if (!job || event.ticket !== ticket) return session;
            return { phase: job.kind === "load" && event.done && job.valid ? "ready" : phase, ticket };
    }
}
