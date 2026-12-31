import { useState } from "react";
import { DialogFrame, Lines, Message, type Connection, type Line, type Tone } from "./Frame";

export interface Summary {
    title: string;
    text: string;
    tone: Exclude<Tone, "info">;
    sections: { title: string; lines: Line[]; tone?: Tone }[];
}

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
    const code = Math.max(0, error.search(/0x[0-9a-f]{8}/i));
    return `${error.slice(0, code)}You don't have the privilege for this (${privilege}). Dataverse says: ${error.slice(code)}`;
}

export const asText = ({ summary: { title, text, sections }, connection, when }: Omit<Result, "isOpen">): string =>
    [title, `Environment: ${connection.name}`, when, text, ...sections.flatMap((section) => ["", `${section.title}:`, ...section.lines.map((line) => `- ${typeof line === "string" ? line : line.text}`)])].join("\n");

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
                    <button type="button" className="btn dark" onClick={onClose}>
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

/** What stays on screen after a result is closed: what happened and where, until the next change or load. */
export function ResultLine({ result, onShow }: { result: Result; onShow: (button: HTMLButtonElement) => void }) {
    return (
        <Message tone={result.summary.tone} key={result.when}>
            {result.summary.text} {result.connection.name}, {result.when}.
            <button type="button" className="link" onClick={(event) => onShow(event.currentTarget)}>
                Show result
            </button>
        </Message>
    );
}
