import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

// The menu of the Mirror design. Same file in every web tool: change it in the design, not here.

/** The arrow keys move and choose within a group of radio buttons. */
export function arrows(event: KeyboardEvent<HTMLElement>) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
    const next = all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length];
    next.focus();
    if (event.currentTarget.getAttribute("role") === "radiogroup") next.click();
}

/** A small menu below the button with the id "from". It closes itself, and then the caller puts the focus back unless isBack is false. */
export function Menu({ from, onClose, children }: { from: string; onClose: (isBack?: boolean) => void; children: ReactNode }) {
    const box = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const menu = box.current;
        const button = document.getElementById(from);
        if (!menu || !button) return;
        const { left, top, bottom } = button.getBoundingClientRect();
        menu.style.left = `${Math.max(8, Math.min(left, innerWidth - menu.offsetWidth - 8))}px`;
        menu.style.top = `${bottom + 5 + menu.offsetHeight > innerHeight ? Math.max(8, top - menu.offsetHeight - 5) : bottom + 5}px`;
        (menu.querySelector<HTMLElement>("[aria-checked=true]") ?? menu.querySelector<HTMLElement>("button"))?.focus();
        const away = (event: PointerEvent) => !(event.target as Element).closest(`.menu, [id="${from}"]`) && onClose(false);
        // Scrolled away from its button.
        const moved = () => Math.abs(button.getBoundingClientRect().top - top) > 1 && onClose(false);
        document.addEventListener("pointerdown", away);
        document.addEventListener("scroll", moved, true);
        return () => {
            document.removeEventListener("pointerdown", away);
            document.removeEventListener("scroll", moved, true);
        };
    }, [from]);
    return (
        <div
            className="menu"
            role="menu"
            aria-label={document.getElementById(from)?.getAttribute("aria-label") ?? undefined}
            id="menu"
            ref={box}
            onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key !== "Escape" && event.key !== "Tab") return arrows(event);
                event.preventDefault();
                onClose();
            }}
        >
            {children}
        </div>
    );
}
