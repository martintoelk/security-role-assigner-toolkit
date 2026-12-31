export type Phase = "empty" | "ready" | "stale";
export type JobKind = "load" | "read" | "write" | "detail";

export interface Session {
    readonly phase: Phase;
    readonly ticket: number;
    readonly job?: { readonly kind: JobKind; readonly valid: boolean };
}

export type SessionEvent =
    | { type: "start"; kind: JobKind }
    | { type: "switched" }
    | { type: "outdated" }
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
