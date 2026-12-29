import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it } from "vitest";
import { get } from "svelte/store";
import AppShell from "../../components/shell/AppShell.svelte";
import { LostText } from "../../js/app/LostText";
import { FlushRegistry } from "../../components/shell/FlushRegistry";
import { AppStore } from "../../js/app/services/AppStore";
import { FakeApi } from "../fake_api";
import { World } from "./world";

const REPO = FakeApi.REPO_ID;

describe("a text that could not be saved", () => {
    let world: World;
    let before: LostText;

    // Folium as it was when the computer ended the session: the question never gets an answer.
    const lostBeforeTheEnd = (title: string, text: string) => {
        void before.offer(REPO, `${title}.md`, title, text);
    };
    const kept = async () =>
        (await (await AppStore.load()).get<{ title: string; text: string }[]>("lost_text")) ?? [];
    const start = async () => {
        render(AppShell, { props: { services: world.services } });
        await waitFor(() => expect(get(world.services.repos.ready)).toBe(true));
    };
    const press = async (name: string) =>
        fireEvent.click(await screen.findByRole("button", { name }));
    const asked = (title: string) => screen.findByText(`${title} was not saved`);

    beforeEach(async () => {
        await World.clear();
        world = new World();
        before = new LostText(
            new FlushRegistry(),
            { ask: () => new Promise<boolean>(() => {}) },
            async () => {},
            () => false,
        );
    });

    it("is kept before the question, and offered again at the next start", async () => {
        lostBeforeTheEnd("Plan", "typed words");
        await waitFor(async () =>
            expect(await kept()).toEqual([
                expect.objectContaining({ repoId: REPO, title: "Plan", text: "typed words" }),
            ]),
        );
        await start();
        expect(await asked("Plan")).toBeInTheDocument();
        await press("Leave it");
        await waitFor(async () => expect(await kept()).toEqual([]));
    });

    it("offers two such texts one after the other", async () => {
        lostBeforeTheEnd("Plan", "first");
        lostBeforeTheEnd("Seeds", "second");
        await waitFor(async () => expect(await kept()).toHaveLength(2));
        await start();
        await asked("Plan");
        expect(screen.queryByText("Seeds was not saved")).toBeNull();
        await press("Leave it");
        await asked("Seeds");
        await waitFor(async () => expect(await kept()).toHaveLength(1));
        await press("Leave it");
        await waitFor(async () => expect(await kept()).toEqual([]));
    });

    // Only an answer of the person removes it.
    it("is kept when another question takes the place of this one", async () => {
        await start();
        const offered = world.services.lost.offer(REPO, "Plan.md", "Plan", "typed words");
        await asked("Plan");
        void world.services.overlays.confirm.ask({ title: "Another", body: "", action: "Yes" });
        await offered;
        expect(await kept()).toHaveLength(1);
    });
});
