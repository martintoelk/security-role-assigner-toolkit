import { useLayoutEffect, type RefObject } from "react";

/** Opens a dialog above everything as long as it is drawn. The browser then gives the focus back to where it was. */
export function useModal(dialog: RefObject<HTMLDialogElement>, focused?: RefObject<HTMLElement>) {
    useLayoutEffect(() => {
        const element = dialog.current!;
        if (element.showModal) element.showModal();
        else element.open = true;
        focused?.current?.focus();
        return () => element.close?.();
    }, []);
}
