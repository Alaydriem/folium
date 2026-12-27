/**
 * Swipe-to-reveal, as arithmetic. The component owns the pointer events and the transform.
 */
export class SwipeActions {
    // Under this much travel the gesture is a tap, and the row's own click stands.
    static readonly SLOP = 8;

    // Past this share of the tray's width, lifting the finger leaves it open.
    static readonly LATCH = 0.4;

    // How far past the tray the row may be dragged.
    static readonly OVERSHOOT = 24;

    static isSwipe(dx: number): boolean {
        return Math.abs(dx) >= SwipeActions.SLOP;
    }

    // Leftward only: the tray is on the right, and the other side holds nothing.
    static offset(dx: number, trayWidth: number, wasOpen: boolean): number {
        const from = wasOpen ? -trayWidth : 0;
        const raw = from + dx;
        if (raw > 0) return 0;
        return Math.max(-(trayWidth + SwipeActions.OVERSHOOT), raw);
    }

    static latches(offset: number, trayWidth: number): boolean {
        if (trayWidth <= 0) return false;
        return Math.abs(offset) >= trayWidth * SwipeActions.LATCH;
    }

    static resting(open: boolean, trayWidth: number): number {
        return open ? -trayWidth : 0;
    }
}
