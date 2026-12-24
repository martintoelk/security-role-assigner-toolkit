import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle } from "@fluentui/react-components";
import { useState } from "react";
import type { Connection } from "./useHost";

export interface Summary {
    title: string;
    /** Name of the environment that was changed. The tool can be connected to another one by now. */
    environment: string;
    text: string;
    sections: { title: string; lines: string[] }[];
}

/** A plain sentence in front of the error that admins meet most. */
export function explain(error: string): string {
    const privilege = /missing (prv\w+) privilege/i.exec(error)?.[1];
    if (!privilege) return error;
    // What the change was about can stand in front of the code. It stays in front.
    const code = Math.max(0, error.search(/0x[0-9a-f]{8}/i));
    return `${error.slice(0, code)}You don't have the privilege for this (${privilege}). Dataverse says: ${error.slice(code)}`;
}

export const asText = ({ title, environment, text, sections }: Summary, when: string): string =>
    [title, `Environment: ${environment}`, when, text, ...sections.flatMap((section) => ["", `${section.title}:`, ...section.lines.map((line) => `- ${line}`)])].join("\n");

/**
 * A ref for the Cancel button of a confirmation, so that Enter changes nothing. Fluent itself focuses
 * the first control of a dialog, which is why this waits for a moment.
 */
export const focusFirst = (button: HTMLElement | null) => void (button && setTimeout(() => button.focus()));

export function Lines({ lines }: { lines: string[] }) {
    return (
        <ul>
            {lines.map((line, index) => (
                <li key={index}>{line}</li>
            ))}
        </ul>
    );
}

/** The environment a change goes to, for the top of its confirmation. */
export function Target({ connection: { name, environment, url } }: { connection: Connection }) {
    return (
        <p className={environment === "Production" ? "target production" : "target"}>
            Environment: <strong>{name}</strong> ({environment})<br />
            {url}
        </p>
    );
}

/** An alert without onOpenChange, so that neither Escape nor a click beside it can throw the result away. */
export function ResultDialog({ summary, when, onClose }: { summary: Summary; when: string; onClose: () => void }) {
    const [copied, setCopied] = useState("");
    const copy = () =>
        window.toolboxAPI.utils.copyToClipboard(asText(summary, when)).then(
            () => setCopied("Copied."),
            () => setCopied("Could not copy. Mark the text and press Ctrl+C."),
        );
    return (
        <Dialog open modalType="alert">
            <DialogSurface>
                <DialogBody>
                    <DialogTitle>{summary.title}</DialogTitle>
                    <DialogContent className="details" tabIndex={0} role="region" aria-label="Result">
                        <p>
                            Environment: <strong>{summary.environment}</strong>
                        </p>
                        <p>{summary.text}</p>
                        {summary.sections.map((section) => (
                            <div key={section.title}>
                                <strong>{section.title}:</strong>
                                <Lines lines={section.lines} />
                            </div>
                        ))}
                    </DialogContent>
                    {copied && <p role="status">{copied}</p>}
                    <DialogActions>
                        <Button onClick={() => void copy()}>Copy</Button>
                        <Button appearance="primary" ref={focusFirst} onClick={onClose}>
                            Close
                        </Button>
                    </DialogActions>
                </DialogBody>
            </DialogSurface>
        </Dialog>
    );
}
