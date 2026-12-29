import { fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FocusTrap } from "../../js/app/overlay/FocusTrap";

describe("the Tab key in a dialog", () => {
    let dialog: HTMLDivElement;
    let trap: FocusTrap;

    const at = (id: string) => dialog.querySelector<HTMLElement>(`#${id}`)!;
    const tab = (id: string, shiftKey = false) => {
        at(id).focus();
        return fireEvent.keyDown(at(id), { key: "Tab", shiftKey });
    };

    beforeEach(() => {
        dialog = document.body.appendChild(document.createElement("div"));
        dialog.innerHTML =
            '<button id="back">Back</button><input id="field" />' +
            '<button id="row" tabindex="-1">A row</button>';
        trap = new FocusTrap(dialog);
    });

    afterEach(() => {
        trap.destroy();
        dialog.remove();
    });

    it("goes round without the parts that Tab does not reach", async () => {
        await tab("field");
        expect(document.activeElement).toBe(at("back"));

        await tab("back", true);
        expect(document.activeElement).toBe(at("field"));
    });

    it("goes round without a part that does not show", async () => {
        at("back").checkVisibility = () => false;

        // False: the browser was kept from going to what stands before the dialog.
        expect(await tab("field", true)).toBe(false);
        expect(document.activeElement).toBe(at("field"));
    });
});
