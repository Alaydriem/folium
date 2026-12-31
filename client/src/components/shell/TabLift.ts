import type { Lift } from "../../js/app/overlay/Lift";
import type { TabManager } from "../../js/app/TabManager";
import { TabDrag } from "./TabDrag";

/**
 * One tab under a finger, from the lift to the drop. A finger gives no event to what it passes,
 * so the page is asked what lies under it.
 */
export class TabLift implements Lift {
    private lifted = false;
    private dragging = false;

    constructor(
        private readonly tabId: string,
        private readonly tabs: TabManager,
        // Says which tab shows as lifted.
        private readonly mark: (tabId: string | null) => void,
    ) {}

    start(): void {
        this.lifted = true;
        this.dragging = false;
        this.mark(this.tabId);
    }

    move(event: PointerEvent): void {
        if (!this.lifted) return;
        if (!this.dragging) TabDrag.shared.start(this.tabId);
        this.dragging = true;
        TabDrag.shared.carry(event.clientX, event.clientY);
    }

    drop(event: PointerEvent): void {
        if (!this.lifted || !this.dragging) return this.cancel();
        const { clientX: x, clientY: y } = event;
        const hit = document.elementFromPoint(x, y);
        const over = hit?.closest<HTMLElement>("[data-tab-slot]")?.dataset.tabSlot;
        if (!over) TabDrag.shared.put(x, y);
        else if (over !== this.tabId) void this.tabs.move(this.tabId, over);
        this.cancel();
    }

    cancel(): void {
        if (!this.lifted) return;
        this.lifted = false;
        this.mark(null);
        if (this.dragging) TabDrag.shared.end();
    }
}
