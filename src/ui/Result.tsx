import { useState } from "react";
import { DialogFrame, Lines, Message, type Line, type Tone } from "./Frame";
import type { Connection } from "./useHost";

export interface Summary {
    title: string;
    text: string;
    /** done only if everything was saved. warning: stopped, or not known. error: something failed. */
    tone: Exclude<Tone, "info">;
    /** The tone marks the head of a section that needs attention. */
    sections: { title: string; lines: Line[]; tone?: Tone }[];
}

/** A result on screen. Its connection is the one that was changed. The tool can be connected to another one by now. */
export interface Result {
    summary: Summary;
    connection: Connection;
    when: string;
    isOpen: boolean;
}

/** A plain sentence in front of the error that admins meet most. */
export function explain(error: string): string {
    const privilege = /missing (prv\w+) privilege/i.exec(error)?.[1];
    if (!privilege) return error;
    // What the change was about can stand in front of the code. It stays in front.
    const code = Math.max(0, error.search(/0x[0-9a-f]{8}/i));
    return `${error.slice(0, code)}You don't have the privilege for this (${privilege}). Dataverse says: ${error.slice(code)}`;
}

export const asText = ({ summary: { title, text, sections }, connection, when }: Omit<Result, "isOpen">): string =>
    [title, `Environment: ${connection.name}`, when, text, ...sections.flatMap((section) => ["", `${section.title}:`, ...section.lines.map((line) => `- ${typeof line === "string" ? line : line.text}`)])].join("\n");

/**
 * A ref for the Cancel button of a confirmation, so that Enter changes nothing. Fluent itself focuses
 * the first control of a dialog, which is why this waits for a moment.
 */
export const focusFirst = (button: HTMLElement | null) => void (button && setTimeout(() => button.focus()));

/** Neither Escape nor a click beside it can throw the result away. */
export function ResultDialog({ result, onClose }: { result: Result; onClose: () => void }) {
    const [copied, setCopied] = useState("");
    const copy = () =>
        window.toolboxAPI.utils.copyToClipboard(asText(result)).then(
            () => setCopied("Copied."),
            () => setCopied("Could not copy. Mark the text and press Ctrl+C."),
        );
    const { summary, connection } = result;
    return (
        <DialogFrame
            title={summary.title}
            connection={connection}
            label="Result"
            status={copied}
            buttons={
                <>
                    <button type="button" className="btn" onClick={() => void copy()}>
                        Copy
                    </button>
                    <button type="button" className="btn primary push" ref={focusFirst} onClick={onClose}>
                        Close
                    </button>
                </>
            }
        >
            <p>{summary.text}</p>
            {summary.sections.map((section) => (
                <div key={section.title}>
                    <p className={section.tone ? `part ${section.tone}` : "part"}>{section.title}</p>
                    <Lines lines={section.lines} />
                </div>
            ))}
        </DialogFrame>
    );
}

/**
 * What stays on screen after a result is closed: what happened and where, until the next change or load.
 * One closing Enter must not make a failure look like a success. It takes the place of a "Last result" button.
 */
export function ResultLine({ result, onShow }: { result: Result; onShow: (button: HTMLButtonElement) => void }) {
    return (
        <Message tone={result.summary.tone} key={result.when}>
            {result.summary.text} {result.connection.name}, {result.when}.
            <button type="button" className="btn link" onClick={(event) => onShow(event.currentTarget)}>
                Show result
            </button>
        </Message>
    );
}
