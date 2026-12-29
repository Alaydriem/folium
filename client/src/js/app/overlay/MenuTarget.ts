import type { Attachment } from "svelte/attachments";
import { ContextMenu } from "./ContextMenu";
import { LongPress } from "./LongPress";
import type { MenuRequest } from "./MenuRequest";

export type { MenuRequest } from "./MenuRequest";

/**
 * Gives one row every way to open its menu. Use it as `{@attach MenuTarget.attach(request)}`.
 * The row has `data-menu-open` while its menu shows.
 */
export class MenuTarget {
    static attach(request: MenuRequest): Attachment<HTMLElement> {
        return (element) => {
            let menu: number | null = null;
            const closed = () => {
                element.removeAttribute("data-menu-open");
                request.onclose?.();
            };
            const open = (e: MouseEvent | KeyboardEvent) => {
                const entries =
                    typeof request.entries === "function" ? request.entries() : request.entries;
                const id = request.overlays.contextMenu.open(e, request.title, entries, {
                    detail: request.detail,
                    kind: request.kind,
                    onclose: closed,
                });
                if (id === null) return;
                menu = id;
                element.setAttribute("data-menu-open", "");
            };
            const key = (e: KeyboardEvent) => {
                if (ContextMenu.isMenuKey(e)) open(e);
            };
            const press = new LongPress(element, open, request.lift);
            element.addEventListener("contextmenu", open);
            element.addEventListener("keydown", key);
            return () => {
                press.destroy();
                element.removeEventListener("contextmenu", open);
                element.removeEventListener("keydown", key);
                // A menu must not act on a row that is gone.
                if (menu !== null) request.overlays.contextMenu.close(menu);
            };
        };
    }
}
