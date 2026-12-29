import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SetupOutcome } from "../../js/bindings";
import { AppStore } from "../../js/app/services/AppStore";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

const ADDRESS = "https://git.example.com/you/garden.git";
const TOKEN = "made-up-token";

describe("the setups that go on", () => {
    let world: World;
    let garden: string;
    let end: (outcome: SetupOutcome) => Promise<void>;
    let reject: (reason: string) => void;

    const setups = () => world.services.repos.setups;
    const job = () => get(setups().jobs)[garden];

    beforeEach(async () => {
        await World.clear();
        world = new World();
        garden = (await world.api.addRepo({ kind: "New", root: "C:/samples/Garden" })).id;
        await world.services.repos.start();
        const connect = world.api.connectSync.bind(world.api);
        vi.spyOn(world.api, "connectSync").mockImplementation(
            (request) =>
                new Promise<SetupOutcome>((resolve, fail) => {
                    end = async (outcome) => {
                        world.api.setupOutcome = outcome;
                        resolve(await connect(request));
                    };
                    reject = fail;
                }),
        );
    });

    it("keeps the step and the numbers with no page there", async () => {
        const run = setups().start(garden, ADDRESS, TOKEN);
        expect(job()).toMatchObject({ address: ADDRESS, phase: "Reaching", outcome: null });

        world.api.events.emitSyncSetup({ repo_id: garden, phase: "Sending", done: 3, total: 9 });
        expect(job()).toMatchObject({ phase: "Sending", done: 3, total: 9 });

        await end({ kind: "Done" });
        await run;
        expect(job().outcome).toEqual({ kind: "Done" });
    });

    it("takes no step of another notebook", async () => {
        void setups().start(garden, ADDRESS, TOKEN);
        const before = job();

        world.api.events.emitSyncSetup({
            repo_id: FakeApi.REPO_ID,
            phase: "Sending",
            done: 5,
            total: 9,
        });

        expect(job()).toEqual(before);
        expect(get(setups().jobs)[FakeApi.REPO_ID]).toBeUndefined();
    });

    it("reads the list again when the setup is done", async () => {
        const list = vi.spyOn(world.api, "listRepos");
        const run = setups().start(garden, ADDRESS, TOKEN);

        await end({ kind: "Done" });
        await run;

        expect(list).toHaveBeenCalled();
    });

    it("holds the token in no job and no store", async () => {
        const kept = vi.spyOn(await AppStore.load(), "set");
        const run = setups().start(garden, ADDRESS, TOKEN);
        expect(world.api.connectSync).toHaveBeenCalledWith({
            repo_id: garden,
            address: ADDRESS,
            token: TOKEN,
        });
        expect(JSON.stringify(get(setups().jobs))).not.toContain(TOKEN);

        await end({ kind: "Failed", failure: { kind: "Token", missing: false } });
        await run;

        expect(JSON.stringify(get(setups().jobs))).not.toContain(TOKEN);
        expect(JSON.stringify(kept.mock.calls)).not.toContain(TOKEN);
    });

    it.each([
        [
            "https://name:made-up-secret@git.example.com/you/garden.git",
            "https://git.example.com/you/garden.git",
        ],
        [
            "https://made-up-secret@git.example.com/you/garden.git",
            "https://git.example.com/you/garden.git",
        ],
        ["name:made-up-secret@git.example.com/you/garden.git", "git.example.com/you/garden.git"],
        [
            "ssh://git:made-up-secret@git.example.com/you/garden.git",
            "ssh://git@git.example.com/you/garden.git",
        ],
        ["ssh://git@git.example.com/you/garden.git", "ssh://git@git.example.com/you/garden.git"],
        ["git@git.example.com:you/garden.git", "git@git.example.com:you/garden.git"],
    ])("sends %s as typed and keeps no secret of it", async (typed, kept) => {
        const run = setups().start(garden, typed, TOKEN);
        expect(world.api.connectSync).toHaveBeenCalledWith(
            expect.objectContaining({ address: typed }),
        );
        expect(job().address).toBe(kept);

        await end({ kind: "Failed", failure: { kind: "Token", missing: false } });
        await run;

        expect(JSON.stringify(get(setups().jobs))).not.toContain("made-up-secret");
    });

    it("ends as a fault with the words of a refused call", async () => {
        const run = setups().start(garden, ADDRESS, TOKEN);

        reject("This notebook has an address already.");
        await run;

        expect(job().outcome).toEqual({
            kind: "Failed",
            failure: { kind: "Other", message: "This notebook has an address already." },
        });
    });

    it("starts no second setup while one runs, and tells Rust to cancel", async () => {
        const cancel = vi.spyOn(world.api, "cancelConnect");
        const run = setups().start(garden, ADDRESS, TOKEN);
        await setups().start(garden, ADDRESS, TOKEN);
        expect(world.api.connectSync).toHaveBeenCalledTimes(1);

        await setups().cancel(garden);
        expect(job().canceling).toBe(true);
        expect(cancel).toHaveBeenCalledWith(garden);
        await end({ kind: "Stopped" });
        await run;
        expect(job().outcome).toEqual({ kind: "Stopped" });
    });

    it("lets Cancel be pressed again when Rust did not take it", async () => {
        vi.spyOn(world.api, "cancelConnect").mockRejectedValue("not now");
        void setups().start(garden, ADDRESS, TOKEN);

        await setups().cancel(garden);

        expect(job().canceling).toBe(false);
    });

    it("forgets a finished setup when the next sync runs", async () => {
        const run = setups().start(garden, ADDRESS, TOKEN);
        await end({ kind: "Done" });
        await run;

        world.api.setSyncState(garden, { kind: "Running" });

        expect(job()).toBeUndefined();
    });
});
