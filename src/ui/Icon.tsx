export const ICONS = {
    "magnifying-glass": "M11.5 7a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM10.3 10.3 14 14",
    "caret-up-down": "M4.5 6 8 2.5 11.5 6M4.5 10 8 13.5 11.5 10",
    "caret-up": "M3 10.5l5-5 5 5",
    "caret-down": "M3 5.5l5 5 5-5",
    "check": "M2.5 8.5 6.3 12.3 13.5 4",
    "minus": "M3 8h10",
    "arrow-right": "M2 8h12M9.5 3.5 14 8l-4.5 4.5",
    "arrow-left": "M14 8H2M6.5 3.5 2 8l4.5 4.5",
    "copy": "M6 6h8v8H6ZM10 2H2v8",
    "warning": "M8 2 15 14H1ZM8 6.5v3M8 11.8h.01",
    "x": "M3.5 3.5l9 9M12.5 3.5l-9 9",
} as const;

/** Only a picture. What it means has to stand beside it, or in the label of its button. */
export const Icon = ({ name, className }: { name: keyof typeof ICONS; className?: string }) => (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={className}>
        <path d={ICONS[name]} />
    </svg>
);
