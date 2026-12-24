import { useEffect, useRef, useState } from "react";
import { NOTHING, step, type Sheet, type SheetEvent, type SheetRules } from "../domain/sheet";

/** Holds the sheet. isStale: it is about another environment than the tool is connected to now, so nothing of it may be shown. */
export function useSheet<Data, Question>(rules: SheetRules<Data>, isStale: boolean) {
    const current = useRef<Sheet<Data, Question>>(NOTHING);
    const [sheet, show] = useState<Sheet<Data, Question>>(NOTHING);
    /** Returns the sheet as it is after the event, for a job that goes on with it. */
    const send = (event: SheetEvent<Data, Question>) => {
        show((current.current = step(rules, current.current, event)));
        return current.current;
    };
    useEffect(() => {
        if (isStale) send({ type: "switched" });
    }, [isStale]);
    // The hook has not told the sheet yet when the screen is drawn for the first time after a switch.
    return { ...(isStale ? step(rules, sheet, { type: "switched" }) : sheet), send };
}
