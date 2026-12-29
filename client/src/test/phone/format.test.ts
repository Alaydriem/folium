import { EditorView } from "@codemirror/view";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneShell } from "../../components/phone/PhoneShell";
import { FilePicker } from "../../js/app/files/FilePicker";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import FormatHarness from "./FormatHarness.svelte";

describe("the bar above the keyboard", () => {
    let world: World;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        world.api.changeOnDisk(FakeApi.REPO_ID, "Beds.md", "Rake the beds");
    });

    afterEach(() => vi.restoreAllMocks());

    async function open(narrow: boolean): Promise<EditorView> {
        // A wide window has the shell of the phone too.
        const phone = new PhoneShell(world.services);
        phone.narrow = narrow;
        const props = { services: world.services, phone, repoId: FakeApi.REPO_ID, path: "Beds.md" };
        const { container } = render(FormatHarness, props);
        const text = await waitFor(() => {
            const found = container.querySelector<HTMLElement>(".cm-editor");
            expect(found?.textContent).toContain("Rake");
            return found!;
        });
        const view = EditorView.findFromDOM(text)!;
        view.contentDOM.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        return view;
    }
    const bar = () => screen.getByRole("toolbar", { name: "Edit" });
    const names = () =>
        within(bar())
            .getAllByRole("button")
            .map((button) => button.getAttribute("aria-label"));

    it("has its usual tools with no selection, and the format tools with one", async () => {
        const view = await open(true);
        expect(names()).toEqual([
            "Link",
            "List",
            "Check box",
            "Bold",
            "Artifact",
            "Attach file",
            "Undo",
        ]);

        view.dispatch({ selection: { anchor: 0, head: 4 } });
        const formats = ["Bold", "Italic", "Strikethrough", "Code", "Link", "More"];
        await waitFor(() => expect(names()).toEqual(["Text style: Normal text", ...formats]));

        view.dispatch({ selection: { anchor: 4 } });
        await waitFor(() => expect(names()).toHaveLength(7));
    });

    it("puts a chosen file where the cursor was when the picker opened", async () => {
        let choose!: (files: File[]) => void;
        vi.spyOn(FilePicker, "pick").mockReturnValue(new Promise((done) => (choose = done)));
        const view = await open(true);
        view.dispatch({ selection: { anchor: 5 } });
        // The text itself cannot have the focus in the page of a test.
        view.scrollDOM.focus();
        const focus = vi.spyOn(view, "focus").mockImplementation(() => {});

        await fireEvent.click(within(bar()).getByRole("button", { name: "Attach file" }));
        view.dispatch({ changes: { from: 0, insert: "Now " } });
        view.scrollDOM.blur();
        choose([new File(["x"], "plan.pdf")]);

        await waitFor(() =>
            expect(view.state.doc.toString()).toBe(
                "Now Rake [plan.pdf](.attachments/Beds.md/plan.pdf)the beds",
            ),
        );
        await waitFor(() => expect(focus).toHaveBeenCalledOnce());
    });

    it("formats the words, and its menu opens up without taking the focus", async () => {
        const view = await open(true);
        view.dispatch({ selection: { anchor: 0, head: 4 } });
        const before = document.activeElement;

        await userEvent.click(await within(bar()).findByRole("button", { name: "Italic" }));
        expect(view.state.doc.toString()).toBe("*Rake* the beds");
        await userEvent.click(within(bar()).getByRole("button", { name: /Text style/ }));
        expect(document.activeElement).toBe(before);
        expect(bar().querySelector(".menu.up")).toBeTruthy();
        await userEvent.click(screen.getByRole("menuitemradio", { name: "Quote" }));
        expect(view.state.doc.toString()).toBe("> *Rake* the beds");
    });

    it("is the only one on a phone, and the floating bar is the only one beside it", async () => {
        const phone = await open(true);
        phone.dispatch({ selection: { anchor: 0, head: 4 } });
        await waitFor(() => expect(names()).toHaveLength(7));
        expect(document.querySelector(".format-bar")).toBeNull();
    });

    it("gives way to the floating bar on a wide window", async () => {
        const view = await open(false);
        view.dispatch({ selection: { anchor: 0, head: 4 } });
        await waitFor(() => expect(document.querySelector(".format-bar")).toBeTruthy());
        expect(screen.queryByRole("toolbar", { name: "Edit" })).toBeNull();
        const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
        document.querySelector(".format-bar")!.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
    });
});
