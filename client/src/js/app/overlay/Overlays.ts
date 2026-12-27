import { Confirm } from "./Confirm";
import { ContextMenu } from "./ContextMenu";
import { OverlayStore } from "./OverlayStore";
import { Panel } from "./Panel";
import { Prompt } from "./Prompt";
import { Toast } from "./Toast";

/**
 * The menus, questions, panel and toast of one window. The page creates one, `OverlayHost`
 * draws it, and `OverlayContext` hands it down.
 */
export class Overlays {
    readonly store = new OverlayStore();
    readonly contextMenu = new ContextMenu(this.store);
    readonly confirm = new Confirm(this.store);
    readonly prompt = new Prompt(this.store);
    readonly panel = new Panel(this.store);
    readonly toast = new Toast(() => this.store.host);
}
