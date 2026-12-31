/** Whether the page area takes two sides, and where the line between them may stand. */
export class SplitRoom {
    static readonly LEAST = 360;
    // The width of the space between the sides, in pixels.
    static readonly GAP = 8;
    static readonly STEP = 0.02;
    static readonly EQUAL = 0.5;

    // A room of 0 is one that was not measured yet.
    static fits(room: number): boolean {
        return room <= 0 || room >= 2 * SplitRoom.LEAST + SplitRoom.GAP;
    }

    // The part of the left side, of the width that the two sides have together.
    static share(wanted: number, room: number): number {
        if (room <= 0) return wanted;
        const least = Math.min(SplitRoom.EQUAL, SplitRoom.LEAST / (room - SplitRoom.GAP));
        return Math.max(least, Math.min(1 - least, wanted));
    }
}
