import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon } from "./Icon";
import { useModal } from "./modal";

export interface Connection {
    name: string;
    url: string;
    environment: string;
}

const isProduction = (connection?: Connection) => connection?.environment === "Production";
export const ProductionMark = () => <span className="production-mark">PRODUCTION</span>;

/** The red band. In every tool that writes, as long as it is connected to Production. */
export const ProductionBand = ({ connection }: { connection?: Connection }) =>
    isProduction(connection) ? (
        <div className="band">
            <Icon name="warning" />
            PRODUCTION, {connection!.name}
        </div>
    ) : null;

/** Always on top, and always the same: name of the tool, environment, options of the tool, Load / Refresh. */
export function Header({ title, connection, isEmpty, onLoad, children }: { title: string; connection?: Connection; isEmpty?: boolean; onLoad: () => void; children?: ReactNode }) {
    return (
        <header>
            <ProductionBand connection={connection} />
            <div className="bar">
                <h1>{title}</h1>
                <span className="environment" title={connection?.url}>
                    <span className="sr-only">Environment: </span>
                    {!connection ? "Not connected" : connection.name.toLowerCase().includes(connection.environment.toLowerCase()) ? connection.name : `${connection.name}, ${connection.environment}`}
                </span>
                {children}
                <button type="button" className={isEmpty ? "btn dark push" : "btn push"} id="load" onClick={onLoad}>
                    Load / Refresh
                </button>
            </div>
        </header>
    );
}

export type Tone = "error" | "warning" | "done" | "info";

/**
 * One sentence about the whole tool, below the headline. Give it another key to have the same sentence announced again.
 * done: something was changed or saved. info: nothing was wrong and nothing was changed.
 */
export function Message({ tone, children }: { tone: Tone; children: ReactNode }) {
    const line = useRef<HTMLParagraphElement>(null);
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

interface FrameProps {
    title: string;
    connection: Connection;
    label: string;
    loss?: string;
    text?: string;
    status?: string;
    /** Left out for a dialog that Escape may not close. */
    onClose?: () => void;
    buttons: ReactNode;
    children: ReactNode;
}

/** Every dialog in the same order: question, what is at stake, environment, details, buttons. The focus starts on the question. */
export function DialogFrame({ title, connection, label, loss, text, status, onClose, buttons, children }: FrameProps) {
    const id = useId();
    const dialog = useRef<HTMLDialogElement>(null);
    const question = useRef<HTMLHeadingElement>(null);
    useModal(dialog, question);
    return (
        <dialog
            ref={dialog}
            aria-labelledby={`${id}title`}
            aria-describedby={`${id}text`}
            onCancel={(event) => {
                event.preventDefault();
                onClose?.();
            }}
            onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                onClose?.();
            }}
        >
            <div className="top">
                <h2 id={`${id}title`} tabIndex={-1} ref={question}>
                    {title}
                </h2>
                <div id={`${id}text`}>
                    {loss && <p className="loss">{loss}</p>}
                    {text && <p>{text}</p>}
                    <p className="where">
                        {isProduction(connection) ? <ProductionMark /> : `${connection.environment}: `}
                        <strong>{connection.name}</strong>
                        <span className="url">{connection.url}</span>
                    </p>
                </div>
            </div>
            <div className="diff" tabIndex={0} role="region" aria-label={label}>
                {children}
            </div>
            {status && (
                <p className="status" role="status">
                    {status}
                </p>
            )}
            <div className="buttons">{buttons}</div>
        </dialog>
    );
}

/** The button that writes. It names the environment, and is red in Production. */
export const ApplyButton = ({ connection, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { connection: Connection }) => (
    <button type="button" className={isProduction(connection) ? "btn red" : "btn dark"} {...rest}>
        Apply to {isProduction(connection) ? "PRODUCTION" : connection.name}
    </button>
);

export interface Reviewed {
    id: string;
    name: string;
    note: string;
    added: { name: string; note?: string }[];
    removed: { name: string; note?: string }[];
    kept?: string;
    warning?: string;
}

const LIMIT = 500;

export function Review({ list }: { list: readonly Reviewed[] }) {
    const line = (sign: "+" | "−", { name, note }: { name: string; note?: string }) => (
        <li className={sign === "+" ? "p" : "m"} key={sign + name + (note ?? "")}>
            <span aria-hidden="true">{sign}</span>
            <span>
                <span className="sr-only">{sign === "+" ? "Add " : "Remove "}</span>
                {name}
            </span>
            <span>{note}</span>
        </li>
    );
    return (
        <>
            {list.slice(0, LIMIT).map(({ id, name, note, added, removed, kept, warning }) => (
                <div key={id}>
                    <h3>
                        {name}
                        <span>{note}</span>
                    </h3>
                    <ul>
                        {warning && <li className="w">{warning}</li>}
                        {removed.map((entry) => line("−", entry))}
                        {added.map((entry) => line("+", entry))}
                        {kept && <li className="s">{kept}</li>}
                    </ul>
                </div>
            ))}
            {list.length > LIMIT && <p>...and {(list.length - LIMIT).toLocaleString()} more</p>}
        </>
    );
}

export type Line = string | { change: "gain" | "loss"; text: string };

export const Lines = ({ lines }: { lines: readonly Line[] }) => (
    <ul className="changes">
        {lines.map((line, index) => (
            <li className="line" key={index}>
                {typeof line === "string" ? (
                    line
                ) : (
                    <>
                        <span className={`tag ${line.change}`}>{line.change === "gain" ? "+ Add" : "− Remove"}</span>
                        <span>{line.text}</span>
                    </>
                )}
            </li>
        ))}
    </ul>
);

/** What a question has to say before the list of changes. */
export const Notes = ({ warnings, notes }: { warnings: readonly string[]; notes: readonly string[] }) => (
    <>
        {warnings.length > 0 && (
            <div className="message warning">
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

interface BusyProps {
    label: string;
    environment?: string;
    note?: string;
    progress?: { completed: number; total: number; left?: string; item?: string };
    action?: { label: string; onClick: () => void; isWaiting?: boolean };
}

/** Covers the tool while something runs. Only the label and the note are announced, not every single step. */
export function Busy({ label, environment = "not connected", note, progress, action }: BusyProps) {
    const id = useId();
    const dialog = useRef<HTMLDialogElement>(null);
    const title = useRef<HTMLHeadingElement>(null);
    useModal(dialog, title);
    return (
        <dialog className="busy" ref={dialog} aria-labelledby={id} onCancel={(event) => event.preventDefault()} onKeyDown={(event) => event.key === "Escape" && event.preventDefault()}>
            <div className="top">
                <h2 id={id} tabIndex={-1} ref={title}>
                    {label}
                </h2>
                <p>Environment: {environment}</p>
            </div>
            <div className="diff">
                <progress aria-label={label} value={progress?.completed} max={progress?.total ?? 1} />
                {progress && (
                    <p>
                        {progress.completed.toLocaleString()} of {progress.total.toLocaleString()}
                        {progress.left && `, about ${progress.left} left`}
                        {progress.item && `. Now: ${progress.item}`}
                    </p>
                )}
                <p role="status">{note}</p>
            </div>
            {action && (
                <div className="buttons">
                    <button type="button" className="btn" aria-disabled={action.isWaiting} onClick={() => !action.isWaiting && action.onClick()}>
                        {action.label}
                    </button>
                </div>
            )}
        </dialog>
    );
}
