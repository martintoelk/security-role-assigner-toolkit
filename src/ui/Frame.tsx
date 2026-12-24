import { Dialog, DialogSurface, ProgressBar, Spinner, useFocusFinders } from "@fluentui/react-components";
import { createContext, useContext, useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { Connection } from "./useHost";

// The parts of the shared add-on design that every tool has. Same file in every web tool: change it in the design, not here.

const isProduction = (connection?: Connection) => connection?.environment === "Production";
const ProductionMark = () => <span className="production-mark">Production</span>;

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

export type Tone = "error" | "warning" | "done" | "info";

/**
 * One sentence about the whole tool, between the toolbar and the lists. It comes into view, because in a small
 * window the button that caused it is far below. Give it another key to have the same sentence announced again.
 * done: something was changed or saved. info: nothing was wrong and nothing was changed.
 */
export function Message({ tone, children }: { tone: Tone; children: ReactNode }) {
    const line = useRef<HTMLParagraphElement>(null);
    // In braces: newer browsers return a promise here, and React would call it as the clean-up.
    useEffect(() => {
        line.current?.scrollIntoView?.({ block: "nearest" });
    }, []);
    return (
        <p className={`message ${tone}`} role={tone === "error" ? "alert" : "status"} ref={line}>
            {tone === "error" ? <strong>Error: </strong> : tone === "warning" && <strong>Warning: </strong>}
            {children}
        </p>
    );
}

interface BarProps {
    headline: string;
    detail: string;
    connection?: Connection;
    /** For a tool that never writes. The bar is red only where something in Production can be changed. */
    isReadOnly?: boolean;
    children: ReactNode;
}

/** What is checked or shown, in which environment, and what can be done with it. */
export function ActionBar({ headline, detail, connection, isReadOnly, children }: BarProps) {
    // Keeps Fluent's focus manager alive. Otherwise it ends with the last dialog, before it has shown the page to
    // screen readers again, and #root stays aria-hidden. The bar is the part that is always on screen.
    useFocusFinders();
    const isRed = isProduction(connection) && !isReadOnly;
    return (
        <footer className={isRed ? "action-bar production" : "action-bar"}>
            <p className="say">
                <strong>
                    {isRed && <ProductionMark />}
                    <span role="status">{headline}</span>
                </strong>
                <span>
                    {connection && `${connection.name}. `}
                    {detail}
                </span>
            </p>
            <div className="actions">{children}</div>
        </footer>
    );
}

/** An action in the bar. While it can't work yet it looks so, but can still be pressed: onClick then says what is missing. */
export const BarButton = ({ isReady, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { isReady: boolean }) => <button type="button" className="btn" aria-disabled={!isReady} {...rest} />;

/** Ids of what a screen reader has to say when a question opens: where, and the warnings. */
const Described = createContext("");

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
    const id = useId();
    const surface = useRef<HTMLDivElement>(null);
    // In a low window the whole dialog scrolls, and the focus would scroll the question and the environment away.
    useEffect(() => {
        if (surface.current) surface.current.scrollTop = 0;
    }, []);
    return (
        <Dialog open modalType={onClose ? "modal" : "alert"} onOpenChange={onClose}>
            <DialogSurface ref={surface} className="dialog" aria-labelledby={`${id}title`} aria-describedby={`${id}where ${id}notes`}>
                <h2 className="title" id={`${id}title`}>
                    {title}
                </h2>
                <p className={isProduction(connection) ? "where production" : "where"} id={`${id}where`}>
                    {isProduction(connection) ? <ProductionMark /> : `${connection.environment}: `}
                    <strong>{connection.name}</strong>
                    <span className="url">{connection.url}</span>
                </p>
                <div className="details" tabIndex={0} role="region" aria-label={label}>
                    <Described.Provider value={`${id}notes`}>{children}</Described.Provider>
                </div>
                {status && <p role="status">{status}</p>}
                <div className="buttons">{buttons}</div>
            </DialogSurface>
        </Dialog>
    );
}

/** The button that does it. It repeats the verb of the question, and shows if access is given or taken. */
export function ConfirmButton({ change, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { change?: "gain" | "loss" }) {
    return (
        <button type="button" className={change === "loss" ? "btn primary loss" : "btn primary"} {...rest}>
            {change && (change === "gain" ? <Plus /> : <Minus />)}
            {children}
        </button>
    );
}

/** One line of a question or a result. A change says in front if access is given or taken. */
export type Line = string | { change: "gain" | "loss"; text: string };

export function Lines({ lines }: { lines: Line[] }) {
    return (
        <ul className="changes">
            {lines.map((line, index) => (
                <li className="line" key={index}>
                    {typeof line === "string" ? (
                        line
                    ) : (
                        <>
                            <span className={`tag ${line.change}`}>
                                {line.change === "gain" ? <Plus /> : <Minus />}
                                {line.change === "gain" ? "Add" : "Remove"}
                            </span>
                            <span>{line.text}</span>
                        </>
                    )}
                </li>
            ))}
        </ul>
    );
}

/** What a question has to say before the list of changes. */
export function Notes({ warnings, notes }: { warnings: string[]; notes: string[] }) {
    const id = useContext(Described);
    return (
        <>
            {warnings.length > 0 && (
                <div className="message warning" id={id}>
                    {warnings.map((warning) => (
                        <p key={warning}>
                            <strong>Warning:</strong> {warning}
                        </p>
                    ))}
                </div>
            )}
            {notes.map((note) => (
                <p key={note}>{note}</p>
            ))}
        </>
    );
}

interface BusyProps {
    /** What is running, such as "Adding roles". */
    label: string;
    /** Name of the environment it is about. */
    environment?: string;
    /** What the user has to know while it runs, for example that an answer takes long. */
    note?: string;
    progress?: { completed: number; total: number; left?: string };
    /** Stops or cancels. isWaiting: it was pressed and waits for the change that is already on its way. */
    action?: { label: string; onClick: () => void; isWaiting?: boolean };
}

/** Covers the tool while something runs. Only the label and the note are announced, not every single step. */
export function Busy({ label, environment = "not connected", note, progress, action }: BusyProps) {
    return (
        <div className="busy">
            <div>
                {!progress && <Spinner aria-hidden="true" />}
                <div role="status">
                    <strong>{label}</strong>
                    {note && <p>{note}</p>}
                </div>
                <p>Environment: {environment}</p>
                {progress && (
                    <>
                        <ProgressBar aria-label={label} value={progress.completed} max={progress.total} />
                        <p>
                            {progress.completed.toLocaleString()} of {progress.total.toLocaleString()}
                            {progress.left && `, about ${progress.left} left`}
                        </p>
                    </>
                )}
                {action && (
                    <button type="button" className="btn" autoFocus={Boolean(progress)} aria-disabled={action.isWaiting} onClick={action.onClick}>
                        {action.label}
                    </button>
                )}
            </div>
        </div>
    );
}
