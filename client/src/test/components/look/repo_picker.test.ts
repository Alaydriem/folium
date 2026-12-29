import { fireEvent, render, screen, within } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { get, writable } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import RepoPicker from "../../../components/look/panels/RepoPicker.svelte";
import type { Repo } from "../../../js/bindings";
import { ViewChoice } from "../../../js/app/ViewChoice";
import { FakeApi } from "../../fake_api";

async function picker(names = ["Garden", "Workshop"]) {
    const api = new FakeApi();
    const repos: Repo[] = [];
    for (const name of names) {
        repos.push(await api.addRepo({ kind: "New", root: `C:/samples/${name}` }));
    }
    const shown = writable(repos);
    const choice = new ViewChoice(shown);
    const counts = Object.fromEntries(repos.map(({ id }, at) => [id, at === 0 ? 14 : 6]));
    render(RepoPicker, { api, choice, counts });
    return { api, choice, shown };
}

const button = () => screen.getByRole("button", { name: /All shown|Garden|Workshop|notebooks/ });
const open = async () => {
    await fireEvent.click(button());
    return screen.getByRole("dialog", { name: "Notebooks in this view" });
};
const box = (name: string) => screen.getByRole("checkbox", { name: new RegExp(`^${name}`) });

describe("the drop-down of the notebooks of a view", () => {
    it("is not there with only one notebook", async () => {
        await picker(["Garden"]);
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("has a check box, an icon and a count for each shown notebook", async () => {
        await picker();
        const list = await open();
        const rows = within(list).getAllByRole("checkbox");
        expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
            "All shown, 20",
            "Garden, 14",
            "Workshop, 6",
        ]);
        expect(rows.every((row) => (row as HTMLInputElement).checked)).toBe(true);
        expect(list.querySelectorAll("label .sign")).toHaveLength(2);
        expect(within(list).getByText("Changes only this view.")).toBeInTheDocument();
    });

    it("ticks a box with Space, and then shows All shown partly ticked", async () => {
        const user = userEvent.setup();
        const { choice } = await picker();
        await open();

        box("Workshop").focus();
        await user.keyboard(" ");

        expect(get(choice.chosen).map((one) => one.name)).toEqual(["Garden"]);
        expect(box("Workshop")).not.toBeChecked();
        expect((box("All shown") as HTMLInputElement).indeterminate).toBe(true);
        expect(button()).toHaveTextContent("Garden");
    });

    it("goes back to all with the first line", async () => {
        const { choice } = await picker();
        await open();
        await fireEvent.click(box("Garden"));

        await fireEvent.click(box("All shown"));

        expect(get(choice.all)).toBe(true);
    });

    it("closes with Escape, gives the button the focus and keeps the key to itself", async () => {
        await picker();
        await open();

        const free = await fireEvent.keyDown(box("Garden"), { key: "Escape" });

        expect(screen.queryByRole("dialog")).toBeNull();
        expect(button()).toHaveFocus();
        expect(free).toBe(false);
    });

    it("closes with a press outside", async () => {
        await picker();
        await open();

        await fireEvent.pointerDown(document.body);

        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("has a filter only with more than 8 notebooks", async () => {
        await picker(["Garden", "b", "c", "d", "e", "f", "g", "h"]);
        await open();
        expect(screen.queryByRole("searchbox")).toBeNull();
    });

    it("finds a notebook with the filter", async () => {
        await picker(["Garden", "b", "c", "d", "e", "f", "g", "h", "Pond"]);
        await open();

        await fireEvent.input(screen.getByRole("searchbox"), { target: { value: "pon" } });

        await vi.waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(2));
        expect(box("Pond")).toBeInTheDocument();
    });

    it("finds a notebook without its accents, and keeps the order of the list", async () => {
        await picker(["Océane", "b", "c", "d", "e", "f", "g", "h", "Old Oceane pond"]);
        await open();
        const filter = screen.getByRole("searchbox");
        const rows = () =>
            screen.getAllByRole("checkbox").map((row) => row.getAttribute("aria-label"));

        await fireEvent.input(filter, { target: { value: "Oceane" } });
        await vi.waitFor(() => expect(rows()).toHaveLength(3));
        expect(rows().slice(1)).toEqual(["Océane, 14", "Old Oceane pond, 6"]);

        await fireEvent.input(filter, { target: { value: "" } });
        expect(screen.getAllByRole("checkbox")).toHaveLength(10);
    });
});
