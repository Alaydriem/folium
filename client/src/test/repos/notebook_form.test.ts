import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { open } from "@tauri-apps/plugin-dialog";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NotebookForm from "../../components/repos/NotebookForm.svelte";
import type { NotebookPlace } from "../../js/bindings";
import { World } from "../shell/world";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

describe("the form of a new notebook", () => {
    let world: World;

    const show = (on: World = world) => {
        const ondone = vi.fn();
        render(NotebookForm, { props: { services: on.services, ondone } });
        return ondone;
    };
    const field = (name: string) => screen.getByLabelText(name);
    const type = (name: string, value: string) =>
        fireEvent.input(field(name), { target: { value } });
    const create = () => screen.getByRole("button", { name: "Create" });
    const folder = () => field("Folder on this PC") as HTMLInputElement;
    // Longer than the pause before the folder is asked for.
    const pause = () => new Promise((done) => setTimeout(done, 300));
    const ready = async (name = "Garden") => {
        await type("Name", name);
        await waitFor(() => expect(create()).toBeEnabled());
    };

    beforeEach(async () => {
        await World.clear();
        world = new World();
        vi.mocked(open).mockReset();
    });

    it("keeps Create off without a name", async () => {
        show();
        await pause();
        expect(create()).toBeDisabled();

        await type("Name", "   ");
        await pause();
        expect(create()).toBeDisabled();

        await ready();
    });

    it("shows the folder of the name after a pause", async () => {
        const place = vi.spyOn(world.api, "notebookPlace");
        show();

        await type("Name", "Gar");
        await type("Name", "Garden");
        expect(place).not.toHaveBeenCalled();

        await waitFor(() => expect(folder()).toHaveValue("Documents / Garden"));
        expect(place).toHaveBeenCalledTimes(1);
        expect(place).toHaveBeenCalledWith("Garden", null);
    });

    it("drops a late answer for an older name", async () => {
        const answers: ((place: NotebookPlace) => void)[] = [];
        vi.spyOn(world.api, "notebookPlace").mockImplementation(
            () => new Promise((done) => answers.push(done)),
        );
        show();
        await type("Name", "Shed");
        await pause();
        await type("Name", "Garden");
        await pause();

        answers[1]({ root: "C:/samples/Documents/Garden", shown: "Documents / Garden" });
        await waitFor(() => expect(folder()).toHaveValue("Documents / Garden"));
        answers[0]({ root: "C:/samples/Documents/Shed", shown: "Documents / Shed" });
        await pause();

        expect(folder()).toHaveValue("Documents / Garden");
    });

    it("makes the notebook of the name as it was when Create was pressed", async () => {
        const add = vi.spyOn(world.api, "addRepo");
        let answer: (place: NotebookPlace) => void = () => {};
        show();
        await ready();
        await pause();
        vi.spyOn(world.api, "notebookPlace").mockImplementation(
            () => new Promise((done) => (answer = done)),
        );
        await fireEvent.click(create());

        await type("Name", "Shed");
        await fireEvent.click(screen.getByRole("button", { name: "Plant" }));
        answer({ root: "C:/samples/Documents/Garden", shown: "Documents / Garden" });

        await waitFor(() => expect(add).toHaveBeenCalled());
        expect(add).toHaveBeenCalledWith(
            expect.objectContaining({
                name: "Garden",
                icon: null,
                root: "C:/samples/Documents/Garden",
            }),
        );
    });

    it("makes the folder inside the one that was chosen", async () => {
        vi.mocked(open).mockResolvedValue("C:/samples/Plots");
        const add = vi.spyOn(world.api, "addRepo");
        const ondone = show();
        await ready();

        await fireEvent.click(screen.getByRole("button", { name: "Choose" }));
        await waitFor(() => expect(folder()).toHaveValue("Plots / Garden"));
        await fireEvent.click(create());

        await waitFor(() => expect(ondone).toHaveBeenCalled());
        expect(add).toHaveBeenCalledWith({
            kind: "New",
            root: "C:/samples/Plots/Garden",
            name: "Garden",
            dye: null,
            icon: null,
        });
    });

    it("sends the color and the icon that were chosen", async () => {
        const add = vi.spyOn(world.api, "addRepo");
        const ondone = show();
        await ready();
        await fireEvent.click(screen.getByRole("button", { name: "Plant" }));
        await fireEvent.click(screen.getByRole("radio", { name: "Green" }));

        await fireEvent.click(create());

        await waitFor(() => expect(ondone).toHaveBeenCalled());
        expect(add).toHaveBeenCalledWith(expect.objectContaining({ dye: "Green", icon: "plant" }));
    });

    it("has no folder where none can be picked, and asks for no place", async () => {
        const phone = new World(true);
        const place = vi.spyOn(phone.api, "notebookPlace");
        const add = vi.spyOn(phone.api, "addRepo");
        const ondone = show(phone);
        await ready();
        await pause();
        expect(screen.queryByLabelText("Folder on this PC")).toBeNull();
        expect(screen.queryByRole("button", { name: "Choose" })).toBeNull();

        await fireEvent.click(create());

        await waitFor(() => expect(ondone).toHaveBeenCalled());
        expect(place).not.toHaveBeenCalled();
        expect(add).toHaveBeenCalledWith(expect.objectContaining({ root: null }));
    });

    it("asks for no name when git has one", async () => {
        show();
        await ready();
        expect(screen.queryByLabelText("Your name")).toBeNull();
        expect(screen.queryByLabelText("Your email address")).toBeNull();
    });

    it("needs the name and email when none is there, also after Not now", async () => {
        world.api.identity = { name: null, email: null };
        await world.services.repos.author.done();
        const order: string[] = [];
        const save = world.api.setAppSettings.bind(world.api);
        vi.spyOn(world.api, "setAppSettings").mockImplementation((settings) => {
            order.push("saved");
            return save(settings);
        });
        const add = world.api.addRepo.bind(world.api);
        vi.spyOn(world.api, "addRepo").mockImplementation((request) => {
            order.push("added");
            return add(request);
        });
        const ondone = show();
        await screen.findByLabelText("Your name");
        screen.getByText("Git writes them into the history of this notebook.");
        await type("Name", "Garden");
        await type("Your name", "Typed Person");
        expect(create()).toBeDisabled();
        await type("Your email address", "typed@example.invalid");
        await waitFor(() => expect(create()).toBeEnabled());

        await fireEvent.click(create());

        await waitFor(() => expect(ondone).toHaveBeenCalled());
        expect(order).toEqual(["saved", "added"]);
        expect((await world.api.getAppSettings()).author_email).toBe("typed@example.invalid");
    });

    it("does nothing on a second press while the first runs", async () => {
        const add = vi.spyOn(world.api, "addRepo").mockImplementation(() => new Promise(() => {}));
        show();
        await ready();

        await fireEvent.click(create());
        await fireEvent.submit(create().closest("form")!);
        await waitFor(() => expect(add).toHaveBeenCalled());
        await pause();

        expect(create()).toBeDisabled();
        expect(add).toHaveBeenCalledTimes(1);
    });

    it("shows a failure and keeps what was typed", async () => {
        vi.spyOn(world.api, "addRepo").mockRejectedValue("The folder is not there.");
        const ondone = show();
        await ready();

        await fireEvent.click(create());

        expect(await screen.findByRole("alert")).toHaveTextContent("The folder is not there.");
        expect(field("Name")).toHaveValue("Garden");
        expect(create()).toBeEnabled();
        expect(ondone).not.toHaveBeenCalled();
    });
});
