import { describe, expect, it } from "vitest";
import { CoverDrag } from "../../js/app/overlay/CoverDrag";
import { Menu } from "../../js/app/overlay/Menu";
import { SwipeActions } from "../../js/app/overlay/SwipeActions";

const bounds = { width: 1000, height: 800 };
const size = { width: 268, height: 300 };

describe("menu placement", () => {
    it("opens at the pointer", () => {
        expect(Menu.place({ x: 200, y: 100 }, size, bounds)).toEqual({ left: 200, top: 100 });
    });

    it("flips at the right edge", () => {
        expect(Menu.place({ x: 900, y: 100 }, size, bounds).left).toBe(900 - 268);
    });

    it("flips at the bottom edge", () => {
        expect(Menu.place({ x: 200, y: 700 }, size, bounds).top).toBe(700 - 300);
    });

    it("stays inside at the left and top edges", () => {
        expect(Menu.place({ x: 2, y: 3 }, size, bounds)).toEqual({ left: 12, top: 12 });
    });

    it("stays inside when neither side has room", () => {
        const place = Menu.place({ x: 150, y: 200 }, size, { width: 300, height: 320 });
        expect(place).toEqual({ left: 12, top: 12 });
    });

    it("puts a submenu right of its row, or left when there is no room", () => {
        const row = { left: 100, right: 368, top: 200 };
        expect(Menu.beside(row, size, bounds)).toEqual({ left: 368, top: 200 });
        const edge = { left: 700, right: 968, top: 700 };
        expect(Menu.beside(edge, size, bounds)).toEqual({ left: 700 - 268, top: 488 });
    });
});

describe("drag math", () => {
    it("dismisses a cover only after enough travel", () => {
        expect(CoverDrag.isDrag(9)).toBe(false);
        expect(CoverDrag.offset(-40)).toBe(0);
        expect(CoverDrag.dismisses(109)).toBe(false);
        expect(CoverDrag.dismisses(110)).toBe(true);
    });

    it("keeps a swiped row open past the latch point", () => {
        expect(SwipeActions.offset(40, 100, false)).toBe(0);
        expect(SwipeActions.offset(-300, 100, false)).toBe(-124);
        expect(SwipeActions.latches(-39, 100)).toBe(false);
        expect(SwipeActions.resting(SwipeActions.latches(-40, 100), 100)).toBe(-100);
    });
});
