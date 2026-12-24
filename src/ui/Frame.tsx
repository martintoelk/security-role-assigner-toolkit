import { Dialog, DialogSurface } from "@fluentui/react-components";
import { useId, type ReactNode } from "react";
import type { Connection } from "./useHost";

// The parts of the shared add-on design that every tool has. Same file in all three role tools.

const isProduction = (connection?: Connection) => connection?.environment === "Production";

const Glyph = ({ path }: { path: string }) => (
    <svg className="glyph" viewBox="0 0 12 12" aria-hidden="true">
        <path d={path} />
    </svg>
);
/** Access that is gained, and access that is lost. */
export const Plus = () => <Glyph path="M2 6h8M6 2v8" />;
export const Minus = () => <Glyph path="M2 6h8" />;

/** The number of rows behind the name of a list. Nothing while there is no list. */
export const Count = ({ shown, total }: { shown: number; total: number }) => (total ? <span className="count">{shown === total ? total.toLocaleString() : `${shown.toLocaleString()} of ${total.toLocaleString()}`}</span> : null);

/** What helps with the list below. Children come first. */
export function ListHelpers({ onSelectAll, onClear, children }: { onSelectAll: () => void; onClear: () => void; children?: ReactNode }) {
    return (
        <span className="push">
            {children}
            <button type="button" className="btn link" title="Checks the rows shown." onClick={onSelectAll}>
                Select all
            </button>
            <button type="button" className="btn link" title="Also clears rows that are hidden." onClick={onClear}>
                Clear
            </button>
        </span>
    );
}

/** What is checked or shown, in which environment, and what can be done with it. */
export function ActionBar({ headline, detail, connection, children }: { headline: string; detail: string; connection?: Connection; children: ReactNode }) {
    return (
        <footer className={isProduction(connection) ? "action-bar production" : "action-bar"}>
            <p className="say">
                <strong>{headline}</strong>
                <span>
                    {isProduction(connection) && "Production: "}
                    {connection && `${connection.name}. `}
                    {detail}
                </span>
            </p>
            <div className="actions">{children}</div>
        </footer>
    );
}

interface FrameProps {
    title: string;
    /** The environment that the question or the result is about. */
    connection: Connection;
    /** Name of the scrolling part for screen readers. */
    label: string;
    /** What happened since the dialog opened. */
    status?: string;
    /** Left out for a dialog that neither Escape nor a click beside it may close. */
    onClose?: () => void;
    buttons: ReactNode;
    children: ReactNode;
}

/** Every dialog in the same order: question, environment, details, buttons. */
export function DialogFrame({ title, connection, label, status, onClose, buttons, children }: FrameProps) {
    const titleId = useId();
    return (
        <Dialog open modalType={onClose ? "modal" : "alert"} onOpenChange={onClose}>
            <DialogSurface className="dialog" aria-labelledby={titleId}>
                <h2 className="title" id={titleId}>
                    {title}
                </h2>
                <p className={isProduction(connection) ? "where production" : "where"}>
                    {connection.environment}: <strong>{connection.name}</strong>
                    <span>{connection.url}</span>
                </p>
                <div className="details" tabIndex={0} role="region" aria-label={label}>
                    {children}
                </div>
                {status && <p role="status">{status}</p>}
                <div className="buttons">{buttons}</div>
            </DialogSurface>
        </Dialog>
    );
}

export function Lines({ lines }: { lines: string[] }) {
    return (
        <ul className="changes">
            {lines.map((line, index) => (
                <li className="line" key={index}>
                    {line}
                </li>
            ))}
        </ul>
    );
}

/** What a question has to say before the list of changes. */
export function Notes({ warnings, notes }: { warnings: string[]; notes: string[] }) {
    return (
        <>
            {warnings.map((warning) => (
                <p className="message warning" key={warning}>
                    <strong>Warning:</strong> {warning}
                </p>
            ))}
            {notes.map((note) => (
                <p key={note}>{note}</p>
            ))}
        </>
    );
}
