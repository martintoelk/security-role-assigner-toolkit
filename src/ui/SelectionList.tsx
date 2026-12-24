import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

const ROW_HEIGHT = 24;
const OVERSCAN = 8;
/** With less than this for each column, the optional ones are left out. */
const COLUMN_WIDTH = 145;

export interface Column<T> {
    header: string;
    /** CSS grid width, such as "2fr" or "90px". */
    width: string;
    value: (item: T) => string;
    /** Left out when the list is narrow, so that the names stay readable. */
    isOptional?: boolean;
    /** The name of the row. Written once in full ink where several rows in a row share it. */
    isName?: boolean;
}

interface Props<T> {
    label: string;
    items: T[];
    columns: Column<T>[];
    checkedIds: ReadonlySet<string>;
    onToggle: (ids: string[], checked: boolean) => void;
    /** Shown instead of rows when there are none. */
    empty: string;
}

/**
 * A multi-select list that only renders the rows on screen, so tens of thousands of rows stay fast.
 * Mouse: click a header to sort, a row to check it, Shift+click for a range. Keyboard: one Tab stop,
 * then arrows, Page Up/Down, Home and End to move, Space to check, Shift+Space for a range.
 */
export function SelectionList<T extends { id: string }>({ label, items, columns: allColumns, checkedIds, onToggle, empty }: Props<T>) {
    const listId = useId();
    const scroller = useRef<HTMLDivElement>(null);
    const header = useRef<HTMLDivElement>(null);
    const anchor = useRef<string>();
    const [sort, setSort] = useState<{ column: number; ascending: boolean }>();
    const [scrollTop, setScrollTop] = useState(0);
    const [height, setHeight] = useState(400);
    const [isNarrow, setNarrow] = useState(false);
    const [isKeyboard, setKeyboard] = useState(false);
    const columns = useMemo(() => allColumns.filter((column) => !(isNarrow && column.isOptional)), [allColumns, isNarrow]);
    const [activeId, setActiveId] = useState<string>();

    const rows = useMemo(() => {
        if (!sort) return items;
        const value = allColumns[sort.column].value;
        const direction = sort.ascending ? 1 : -1;
        return [...items].sort((left, right) => direction * value(left).localeCompare(value(right)) || allColumns[0].value(left).localeCompare(allColumns[0].value(right)));
    }, [items, allColumns, sort]);
    const active = Math.max(0, rows.findIndex((row) => row.id === activeId));

    useLayoutEffect(() => {
        const element = scroller.current;
        if (!element) return;
        const observer = new ResizeObserver(() => {
            setHeight(element.clientHeight);
            setNarrow(element.clientWidth < allColumns.length * COLUMN_WIDTH);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [allColumns.length]);

    // A shorter list can leave the old scroll position past its end.
    useEffect(() => setScrollTop(scroller.current?.scrollTop ?? 0), [rows.length]);

    const toggle = (item: T, range: boolean) => {
        const from = range ? rows.findIndex((row) => row.id === anchor.current) : -1;
        const to = rows.indexOf(item);
        if (from >= 0) onToggle(rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((row) => row.id), true);
        else onToggle([item.id], !checkedIds.has(item.id));
        anchor.current = item.id;
        setActiveId(item.id);
    };

    const moveTo = (index: number) => {
        const element = scroller.current;
        const target = Math.min(rows.length - 1, Math.max(0, index));
        if (!element || target < 0) return;
        setActiveId(rows[target].id);
        const visible = element.clientHeight - (header.current?.offsetHeight ?? 0);
        if (target * ROW_HEIGHT < element.scrollTop) element.scrollTop = target * ROW_HEIGHT;
        else if ((target + 1) * ROW_HEIGHT > element.scrollTop + visible) element.scrollTop = (target + 1) * ROW_HEIGHT - visible;
    };

    const onKeyDown = (event: KeyboardEvent) => {
        const page = Math.max(1, Math.floor(height / ROW_HEIGHT) - 2);
        const target = { ArrowDown: active + 1, ArrowUp: active - 1, PageDown: active + page, PageUp: active - page, Home: 0, End: rows.length - 1 }[event.key];
        if (target !== undefined) moveTo(target);
        else if (event.key === " " && rows[active]) toggle(rows[active], event.shiftKey);
        else return;
        event.preventDefault();
    };

    const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW_HEIGHT) + OVERSCAN);
    /** The first row that is fully in sight. It has its name in full ink, also in the middle of a group. */
    const top = Math.ceil(scrollTop / ROW_HEIGHT);
    const template = { gridTemplateColumns: `24px ${columns.map((column) => `minmax(0, ${column.width})`).join(" ")}` };

    const fullText = (item: T) => allColumns.map((column) => column.value(item)).filter((value) => value !== "").join(", ");

    return (
        <>
            <div className="list" ref={scroller} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
                <div className="list-header" style={template} ref={header}>
                    <span />
                    {columns.map((column) => {
                        const index = allColumns.indexOf(column);
                        const direction = sort?.column === index ? (sort.ascending ? "ascending" : "descending") : undefined;
                        return (
                            <button key={column.header} type="button" aria-label={`Sort by ${column.header}${direction ? `, sorted ${direction}` : ""}`} onClick={() => setSort({ column: index, ascending: direction !== "ascending" })}>
                                {column.header}
                                {direction && (direction === "ascending" ? " ▲" : " ▼")}
                            </button>
                        );
                    })}
                </div>
                {rows.length === 0 && <p className="empty">{empty}</p>}
                <div
                    className="rows"
                    role="listbox"
                    aria-multiselectable="true"
                    aria-label={label}
                    aria-activedescendant={rows.length > 0 && active >= first && active < last ? `${listId}-${active}` : undefined}
                    tabIndex={rows.length > 0 ? 0 : -1}
                    style={{ height: rows.length * ROW_HEIGHT }}
                    onKeyDown={onKeyDown}
                    onFocus={(event) => {
                        if (!event.target.matches(":focus-visible")) return;
                        setKeyboard(true);
                        moveTo(active);
                    }}
                    onBlur={() => setKeyboard(false)}
                >
                    {rows.slice(first, last).map((item, offset) => {
                        const index = first + offset;
                        const checked = checkedIds.has(item.id);
                        return (
                            <div
                                key={item.id}
                                id={`${listId}-${index}`}
                                role="option"
                                aria-selected={checked}
                                aria-posinset={index + 1}
                                aria-setsize={rows.length}
                                aria-label={fullText(item)}
                                className={`list-row${checked ? " checked" : ""}${index === active ? " active" : ""}`}
                                style={{ ...template, height: ROW_HEIGHT, top: index * ROW_HEIGHT }}
                                onMouseDown={(event) => event.shiftKey && event.preventDefault()}
                                onClick={(event) => toggle(item, event.shiftKey)}
                            >
                                <span className={checked ? "box on" : "box"} aria-hidden="true" />
                                {columns.map((column) => (
                                    <span key={column.header} title={fullText(item)} className={column.isName ? (index > 0 && index !== top && column.value(rows[index - 1]) === column.value(item) ? "name same" : "name") : undefined}>
                                        {column.value(item)}
                                    </span>
                                ))}
                            </div>
                        );
                    })}
                </div>
            </div>
            {/* What a mouse shows on hover. Screen readers have it from the row itself. */}
            {isKeyboard && rows[active] && (
                <p className="full" aria-hidden="true">
                    {fullText(rows[active])}
                </p>
            )}
        </>
    );
}
