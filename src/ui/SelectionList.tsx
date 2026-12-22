import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

const ROW_HEIGHT = 28;
const OVERSCAN = 8;

export interface Column<T> {
    header: string;
    /** CSS grid width, such as "2fr" or "90px". */
    width: string;
    value: (item: T) => string;
}

interface Props<T> {
    label: string;
    items: T[];
    columns: Column<T>[];
    checkedIds: ReadonlySet<string>;
    onToggle: (ids: string[], checked: boolean) => void;
}

/**
 * A multi-select list that only renders the rows on screen, so tens of thousands of rows stay fast.
 * Click a header to sort, click a row to check it, Shift+click to check a range.
 */
export function SelectionList<T extends { id: string }>({ label, items, columns, checkedIds, onToggle }: Props<T>) {
    const body = useRef<HTMLDivElement>(null);
    const anchor = useRef<string>();
    const [sort, setSort] = useState<{ column: number; ascending: boolean }>();
    const [scrollTop, setScrollTop] = useState(0);
    const [height, setHeight] = useState(400);

    const rows = useMemo(() => {
        if (!sort) return items;
        const value = columns[sort.column].value;
        const direction = sort.ascending ? 1 : -1;
        return [...items].sort((left, right) => direction * value(left).localeCompare(value(right)) || columns[0].value(left).localeCompare(columns[0].value(right)));
    }, [items, columns, sort]);

    useLayoutEffect(() => {
        const element = body.current;
        if (!element) return;
        const observer = new ResizeObserver(() => setHeight(element.clientHeight));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    // A shorter list can leave the old scroll position past its end.
    useEffect(() => setScrollTop(body.current?.scrollTop ?? 0), [rows.length]);

    const toggle = (item: T, shiftKey: boolean) => {
        const checked = !checkedIds.has(item.id);
        const from = shiftKey ? rows.findIndex((row) => row.id === anchor.current) : -1;
        const to = rows.indexOf(item);
        onToggle(from >= 0 ? rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((row) => row.id) : [item.id], from >= 0 || checked);
        anchor.current = item.id;
    };

    const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW_HEIGHT) + OVERSCAN);
    const template = { gridTemplateColumns: `24px ${columns.map((column) => `minmax(0, ${column.width})`).join(" ")}` };

    return (
        <div className="list" role="group" aria-label={label}>
            <div className="list-body" ref={body} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
                <div className="list-header" style={template}>
                    <span />
                    {columns.map((column, index) => (
                        <button key={column.header} type="button" title={`Sort by ${column.header}`} onClick={() => setSort({ column: index, ascending: sort?.column !== index || !sort.ascending })}>
                            {column.header}
                            {sort?.column === index && (sort.ascending ? " ▲" : " ▼")}
                        </button>
                    ))}
                </div>
                <div style={{ height: rows.length * ROW_HEIGHT, position: "relative" }}>
                    {rows.slice(first, last).map((item, index) => (
                        <label
                            key={item.id}
                            className={checkedIds.has(item.id) ? "list-row checked" : "list-row"}
                            style={{ ...template, height: ROW_HEIGHT, top: (first + index) * ROW_HEIGHT }}
                            onMouseDown={(event) => event.shiftKey && event.preventDefault()}
                        >
                            <input
                                type="checkbox"
                                checked={checkedIds.has(item.id)}
                                aria-label={columns[0].value(item)}
                                onChange={(event) => toggle(item, (event.nativeEvent as MouseEvent).shiftKey)}
                            />
                            {columns.map((column) => (
                                <span key={column.header} title={column.value(item)}>
                                    {column.value(item)}
                                </span>
                            ))}
                        </label>
                    ))}
                </div>
            </div>
        </div>
    );
}
