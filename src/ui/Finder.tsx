import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import type { Item } from "./rules";
import { useModal } from "./modal";

export interface Hit {
    item: Item;
    note: string;
    /** The list it is in. Not set for a role or connection. */
    tab?: string;
}

/** Finds one row of everything that is loaded: type, arrow keys, Enter. Escape or a click beside it closes it. */
export function Finder({ id, title, hits, onHit, onClose }: { id: string; title: string; hits: Hit[]; onHit: (hit: Hit) => void; onClose: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [query, setQuery] = useState("");
    const [at, setAt] = useState(0);
    const shown = useMemo(() => {
        const text = query.trim().toLocaleLowerCase();
        return hits.filter((hit) => hit.item.name.toLocaleLowerCase().includes(text)).slice(0, 60);
    }, [query, hits]);
    useModal(dialog);
    useEffect(() => {
        document.getElementById(`${id}f${at}`)?.scrollIntoView?.({ block: "nearest" });
    }, [at, id]);
    return (
        <dialog
            id="finder"
            className="mirror-dialog"
            aria-label={title}
            ref={dialog}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onClick={(event) => {
                if (event.target === dialog.current) onClose();
            }}
        >
            <label className="find">
                <Icon name="magnifying-glass" />
                <span className="sr-only">{title}</span>
                <input
                    role="combobox"
                    aria-expanded="true"
                    aria-controls={`${id}list`}
                    aria-activedescendant={shown.length ? `${id}f${at}` : undefined}
                    autoComplete="off"
                    autoFocus
                    placeholder={title}
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setAt(0);
                    }}
                    onKeyDown={(event) => {
                        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
                        if (step) setAt(Math.max(0, Math.min(shown.length - 1, at + step)));
                        else if (event.key !== "Enter") return;
                        event.preventDefault();
                        if (!step && shown[at]) onHit(shown[at]);
                    }}
                />
            </label>
            <div className="rows" role="listbox" id={`${id}list`} aria-label="Results" tabIndex={0}>
                {shown.map((hit, index) => (
                    <div key={`${hit.tab ?? ""}${hit.item.id}`} id={`${id}f${index}`} className="opt" role="option" aria-selected={index === at} onClick={() => onHit(hit)}>
                        <span>{hit.item.name}</span>
                        <small>{hit.note}</small>
                    </div>
                ))}
                {!shown.length && (
                    <div className="none" role="option" aria-selected="false" aria-disabled="true">
                        Nothing found
                    </div>
                )}
            </div>
        </dialog>
    );
}
