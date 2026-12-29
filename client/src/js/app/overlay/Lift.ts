/**
 * A row that a held finger lifts: moving it then drags the row, and letting go where it was
 * opens its menu.
 */
export interface Lift {
    start(event: PointerEvent): void;
    move(event: PointerEvent): void;
    drop(event: PointerEvent): void;
    // The row goes back, with no drop.
    cancel(): void;
}
