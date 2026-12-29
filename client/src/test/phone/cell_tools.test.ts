import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import type { Component } from "svelte";
import { beforeEach, describe, expect, it } from "vitest";
import PhoneBottom from "../../components/phone/PhoneBottom.svelte";
import { PhoneShell } from "../../components/phone/PhoneShell";
import { NOTE, TABLE, Table } from "../editor/table_page";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";
import BarHarness from "./BarHarness.svelte";
import PageHarness from "./PageHarness.svelte";

const WIDE = NOTE.replace(TABLE, `<!--octarine-table-cols:[1,2]-->\n${TABLE}`);
const OFF = ["Link", "List", "Check box", "Artifact", "Attach file"];

describe("the edit bar with an open cell", () => {
    let world: World;
    let phone: PhoneShell;
    const repoId = FakeApi.REPO_ID;

    beforeEach(async () => {
        await World.clear();
        world = new World(true);
        phone = new PhoneShell(world.services);
        await world.services.repos.start();
        await world.services.tree.load(repoId);
    });

    const bar = () => screen.getByRole("toolbar", { name: "Edit" });
    const button = (name: string) => within(bar()).getByRole("button", { name });

    const show = () =>
        render(PageHarness, {
            props: {
                services: world.services,
                phone,
                page: PhoneBottom as unknown as Component<Record<string, unknown>>,
                props: { target: { kind: "note", repoId, path: "Sample.md" }, editing: true },
            },
        });

    it("turns off what would write beside the table, and keeps bold and undo", async () => {
        const table = await Table.with(WIDE);
        table.click(1, 0);
        show();
        for (const name of OFF) {
            expect(button(name)).toHaveAttribute("aria-disabled", "true");
            await fireEvent.click(button(name));
        }
        expect(table.text()).toBe(WIDE);
        expect(button("Bold")).not.toHaveAttribute("aria-disabled");
        await fireEvent.click(button("Bold"));
        table.write(table.field!.value.replace("****", "**x**"));
        expect(table.text()).toBe(WIDE.replace("Bean", "Bean**x**"));
        expect(table.at()).toEqual([1, 0]);
        await fireEvent.click(button("Undo"));
        await fireEvent.click(button("Undo"));
        expect(table.text()).toBe(WIDE);
    });

    it("turns all tools on again in the text of the note", async () => {
        const table = await Table.with(WIDE);
        table.click(1, 0);
        show();
        table.key("Escape");
        table.note.editor.view.contentDOM.focus();
        await fireEvent.focusIn(table.note.editor.view.contentDOM);
        for (const name of OFF) expect(button(name)).not.toHaveAttribute("aria-disabled");
    });

    it("turns off the link to another note in the details sheet", async () => {
        world.api.changeOnDisk(repoId, "Garden/Table.md", NOTE);
        document.body.replaceChildren();
        render(BarHarness, {
            props: { services: world.services, phone, repoId, path: "Garden/Table.md" },
        });
        const cell = await waitFor(() => {
            const found = document.querySelector('[data-row="1"][data-column="0"]');
            expect(found).not.toBeNull();
            return found!;
        });
        await fireEvent.mouseDown(cell, { button: 0 });
        expect(document.querySelector("textarea")).not.toBeNull();
        phone.showRelations(repoId, "Garden/Table.md");
        await fireEvent.click(await screen.findByRole("tab", { name: "Relations" }));
        const link = await screen.findByRole("button", { name: "Link to another note" });
        expect(link).toHaveAttribute("aria-disabled", "true");
        await fireEvent.click(link);
        expect((await world.api.openDocument(repoId, "Garden/Table.md")).text).toBe(NOTE);
    });
});
