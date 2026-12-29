import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { createRawSnippet } from "svelte";
import { describe, expect, it, vi } from "vitest";
import BottomSheet from "../../../components/look/panels/BottomSheet.svelte";
import ConflictPair from "../../../components/look/panels/ConflictPair.svelte";
import CoverPicker from "../../../components/look/panels/CoverPicker.svelte";
import HistoryRow from "../../../components/look/panels/HistoryRow.svelte";
import IconPicker from "../../../components/look/panels/IconPicker.svelte";
import IdeaSheet from "../../../components/look/panels/IdeaSheet.svelte";
import LinkPicker from "../../../components/look/panels/LinkPicker.svelte";
import RepoCard from "../../../components/look/panels/RepoCard.svelte";
import SearchSheet from "../../../components/look/panels/SearchSheet.svelte";
import NotePage from "../../../components/look/frames/NotePage.svelte";
import { Sheet } from "../../../js/app/overlay/Sheet";

describe("BottomSheet", () => {
    it("is a modal dialog that Escape and the scrim close", async () => {
        const onclose = vi.fn();
        const { container } = render(BottomSheet, { title: "Winter squash", onclose });

        expect(screen.getByRole("dialog", { name: "Winter squash" })).toHaveAttribute(
            "aria-modal",
            "true",
        );
        await userEvent.keyboard("{Escape}");
        await userEvent.click(container.querySelector("[data-scrim]")!);

        expect(onclose).toHaveBeenCalledTimes(2);
    });
});

describe("IdeaSheet", () => {
    it("saves the idea", async () => {
        const onsave = vi.fn();
        render(IdeaSheet, { place: "Saves to Inbox", onsave });

        screen.getByRole("dialog", { name: "New idea" });
        await userEvent.click(screen.getByRole("button", { name: "Save idea" }));

        expect(onsave).toHaveBeenCalledOnce();
    });
});

describe("IconPicker", () => {
    it("shows the choice and takes a new icon and color", async () => {
        const onicon = vi.fn();
        const oncolor = vi.fn();
        render(IconPicker, { title: "Plants", icon: "plant", color: "Leaf", onicon, oncolor });

        screen.getByRole("dialog", { name: "Plants" });
        expect(screen.getByRole("button", { name: "plant" })).toHaveAttribute(
            "aria-pressed",
            "true",
        );
        await userEvent.click(screen.getByRole("button", { name: "water" }));
        await userEvent.click(screen.getByRole("button", { name: "Plum" }));

        expect(onicon).toHaveBeenCalledWith("water");
        expect(oncolor).toHaveBeenCalledWith("Plum");
    });
});

describe("CoverPicker", () => {
    it("takes a picture or none", async () => {
        const onpick = vi.fn();
        render(CoverPicker, {
            pictures: [{ path: "a/barrel.jpg", name: "barrel.jpg", image: "" }],
            selected: "a/barrel.jpg",
            onpick,
        });

        screen.getByRole("dialog", { name: "Choose a cover" });
        expect(screen.getByRole("button", { name: "barrel.jpg" })).toHaveAttribute(
            "aria-pressed",
            "true",
        );
        await userEvent.click(screen.getByRole("button", { name: "None" }));

        expect(onpick).toHaveBeenCalledWith(null);
    });
});

describe("LinkPicker", () => {
    it("is a list of links to choose from", () => {
        render(LinkPicker);

        screen.getByRole("listbox", { name: "Link to a note" });
    });
});

describe("SearchSheet", () => {
    it("has a list of results", () => {
        render(SearchSheet);

        screen.getByRole("listbox", { name: "Results" });
    });
});

describe("RepoCard", () => {
    it("chooses the repo and opens its menu", async () => {
        const onchoose = vi.fn();
        const onmore = vi.fn();
        render(RepoCard, { name: "Workshop", selected: true, onchoose, onmore });

        const card = screen.getByRole("button", { name: /^Workshop/ });
        expect(card).toHaveAttribute("aria-current", "true");
        await userEvent.click(card);
        await userEvent.click(screen.getByRole("button", { name: "More for Workshop" }));

        expect(onchoose).toHaveBeenCalledOnce();
        expect(onmore).toHaveBeenCalledOnce();
    });
});

describe("ConflictPair", () => {
    it("takes one of the two texts", async () => {
        const onleft = vi.fn();
        const onright = vi.fn();
        render(ConflictPair, {
            leftTitle: "This computer",
            rightTitle: "Phone",
            mine: "Water at night.",
            theirs: "Water at dawn.",
            onleft,
            onright,
        });

        const [left, right] = screen.getAllByRole("button", { name: "Use this one" });
        await userEvent.click(left);
        await userEvent.click(right);

        expect(onleft).toHaveBeenCalledOnce();
        expect(onright).toHaveBeenCalledOnce();
    });
});

describe("ConflictPair with its own lines", () => {
    it("shows the lines of the holder in place of the plain text", () => {
        const lines = createRawSnippet(() => ({ render: () => "<mark>at night</mark>" }));
        render(ConflictPair, { mine: "Water.", leftLines: lines });

        expect(screen.getByText("at night")).toBeInTheDocument();
        expect(screen.queryByText("Water.")).toBeNull();
    });
});

describe("HistoryRow", () => {
    it("brings a file back", async () => {
        const onaction = vi.fn();
        render(HistoryRow, { title: "Pepper", detail: "Deleted on Phone", onaction });

        await userEvent.click(screen.getByRole("button", { name: "Bring back" }));

        expect(onaction).toHaveBeenCalledOnce();
    });
});

describe("NotePage", () => {
    it("says that the relations have no room in a narrow page", () => {
        const onfit = vi.fn();
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
        render(NotePage, { onfit });

        expect(onfit).toHaveBeenLastCalledWith(false);
    });

    it("says that they fit beside a note that keeps its width", () => {
        const onfit = vi.fn();
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1032);
        render(NotePage, { onfit });

        expect(onfit).toHaveBeenLastCalledWith(true);
    });
});

describe("Sheet drag", () => {
    function sheet() {
        const element = document.createElement("div");
        element.innerHTML = "<button>Beds</button><input />";
        document.body.append(element);
        const close = vi.fn();
        const drag = new Sheet(element, close);
        const [button, input] = element.children;
        return { element, button, input, close, drag };
    }

    function pointer(on: Element, type: string, clientY: number): void {
        on.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY }));
    }

    // True when the touch is stopped, so the browser does not scroll.
    function touch(on: Element, clientY: number): boolean {
        const event = new Event("touchmove", { bubbles: true, cancelable: true });
        Object.defineProperty(event, "touches", { value: [{ clientX: 0, clientY }] });
        on.dispatchEvent(event);
        return event.defaultPrevented;
    }

    it("is dragged away from a button in content that is at its top", () => {
        const { button, close } = sheet();
        pointer(button, "pointerdown", 200);
        expect(touch(button, 205)).toBe(true);
        pointer(button, "pointermove", 400);
        pointer(button, "pointerup", 400);
        expect(close).toHaveBeenCalledOnce();
    });

    // A page that is busy gets few of the moves, and the lift says where the finger was.
    it("measures a drag to where the finger lifted", () => {
        const { button, close } = sheet();
        pointer(button, "pointerdown", 200);
        pointer(button, "pointermove", 290);
        pointer(button, "pointerup", 520);
        expect(close).toHaveBeenCalledOnce();
    });

    it("stays when the finger came back before it lifted", () => {
        const { button, close } = sheet();
        pointer(button, "pointerdown", 200);
        pointer(button, "pointermove", 400);
        pointer(button, "pointerup", 220);
        expect(close).not.toHaveBeenCalled();
    });

    it("lets the content scroll when the first move is up", () => {
        const { button, close } = sheet();
        pointer(button, "pointerdown", 200);
        expect(touch(button, 190)).toBe(false);
        expect(touch(button, 400)).toBe(false);
        pointer(button, "pointermove", 400);
        pointer(button, "pointerup", 400);
        expect(close).not.toHaveBeenCalled();
    });

    it("is dragged by its top strip when the content is scrolled", () => {
        const { element, button, close } = sheet();
        element.scrollTop = 80;
        pointer(button, "pointerdown", 20);
        expect(touch(button, 20)).toBe(true);
        pointer(button, "pointermove", 220);
        pointer(button, "pointerup", 220);
        expect(close).toHaveBeenCalledOnce();
    });

    it("leaves the content below the strip to scroll back up", () => {
        const { element, button, close } = sheet();
        element.scrollTop = 80;
        pointer(button, "pointerdown", 200);
        expect(touch(button, 300)).toBe(false);
        pointer(button, "pointermove", 400);
        pointer(button, "pointerup", 400);
        expect(close).not.toHaveBeenCalled();
    });

    it("forgets a press of a mouse that was released outside of it", () => {
        const { element, button, close } = sheet();
        const mouse = (type: string, clientY: number, buttons: number) => {
            const event = new MouseEvent(type, { bubbles: true, clientY, buttons });
            Object.defineProperty(event, "pointerType", { value: "mouse" });
            button.dispatchEvent(event);
        };
        mouse("pointerdown", 200, 1);
        // Back over the sheet with no button held.
        mouse("pointermove", 400, 0);
        mouse("pointerup", 400, 0);

        expect(element.style.transform).toBe("");
        expect(close).not.toHaveBeenCalled();
    });

    it("follows the first finger only", () => {
        const { button, close } = sheet();
        const finger = (id: number, type: string, clientY: number) => {
            const event = new MouseEvent(type, { bubbles: true, clientY });
            Object.defineProperty(event, "pointerId", { value: id });
            Object.defineProperty(event, "isPrimary", { value: id === 1 });
            button.dispatchEvent(event);
        };
        finger(1, "pointerdown", 200);
        finger(2, "pointerdown", 600);
        finger(2, "pointerup", 600);
        finger(1, "pointermove", 400);
        finger(1, "pointerup", 400);

        expect(close).toHaveBeenCalledOnce();
    });

    it("starts fresh with a new first finger when the end of the last one was lost", () => {
        const { button, close } = sheet();
        const finger = (id: number, type: string, clientY: number) => {
            const event = new MouseEvent(type, { bubbles: true, clientY });
            Object.defineProperty(event, "pointerId", { value: id });
            Object.defineProperty(event, "isPrimary", { value: true });
            button.dispatchEvent(event);
        };
        finger(1, "pointerdown", 200);
        finger(2, "pointerdown", 200);
        finger(2, "pointermove", 400);
        finger(2, "pointerup", 400);

        expect(close).toHaveBeenCalledOnce();
    });

    it("leaves a drag in a field to the field", () => {
        const { input, close } = sheet();
        pointer(input, "pointerdown", 200);
        expect(touch(input, 300)).toBe(false);
        pointer(input, "pointermove", 400);
        pointer(input, "pointerup", 400);
        expect(close).not.toHaveBeenCalled();
    });
});
