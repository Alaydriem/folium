import { beforeEach, describe, expect, it, vi } from "vitest";
import { StorageBridge } from "../../js/app/artifact/StorageBridge";
import { FakeApi } from "../fake_api";

/** The window of one frame, as the bridge sees it. */
class Frame {
    readonly window = { postMessage: vi.fn() };
    readonly element = { contentWindow: this.window } as unknown as HTMLIFrameElement;

    send(data: unknown): void {
        const event = new MessageEvent("message", { data, origin: "null" });
        Object.defineProperty(event, "source", { value: this.window });
        globalThis.dispatchEvent(event);
    }
}

const settled = () => new Promise((done) => setTimeout(done, 0));

describe("StorageBridge", () => {
    const repo = FakeApi.REPO_ID;
    let api: FakeApi;

    beforeEach(() => {
        api = new FakeApi();
    });

    function open(path: string, data: Record<string, string> = {}) {
        const frame = new Frame();
        const ticket = StorageBridge.ticket(`http://artifact.localhost/token/${path}`, data);
        const bridge = new StorageBridge(frame.element, api, repo, path, ticket);
        const page = `/token/${path}`;
        const write = (op: string, name?: string, value?: unknown) =>
            frame.send({ folium: "storage", token: ticket.token, page, op, name, value });
        return { frame, ticket, bridge, write, page };
    }

    it("saves what its own frame writes, removes and clears", async () => {
        const { write, bridge } = open("a.html");

        write("set", "count", "1");
        write("set", "count", "2");
        write("set", "other", "x");
        write("remove", "other");
        await settled();
        expect(await api.artifactStorageAll(repo, "a.html")).toEqual({ count: "2" });

        write("clear");
        await settled();
        expect(await api.artifactStorageAll(repo, "a.html")).toEqual({});
        bridge.close();
    });

    it("writes many changes of one key without a call for each", async () => {
        const set = vi.spyOn(api, "artifactStorageSet");
        const { write, bridge } = open("a.html");

        for (let count = 0; count < 500; count++) write("set", "count", String(count));
        await settled();

        expect(set.mock.calls.length).toBeLessThan(5);
        expect(await api.artifactStorageGet(repo, "a.html", "count")).toBe("499");
        bridge.close();
    });

    it("counts only messages from its own frame", async () => {
        const { ticket, bridge } = open("a.html");
        const stranger = new Frame();

        stranger.send({
            folium: "storage",
            token: ticket.token,
            op: "set",
            name: "count",
            value: "1",
        });
        await settled();

        expect(await api.artifactStorageAll(repo, "a.html")).toEqual({});
        bridge.close();
    });

    it("gives one artifact no way to the data of another", async () => {
        await api.artifactStorageSet(repo, "b.html", "secret", "of b");
        const a = open("a.html");
        const b = open("b.html", await api.artifactStorageAll(repo, "b.html"));

        // The token of the other frame, and fields that name the other artifact.
        a.frame.send({
            folium: "storage",
            token: b.ticket.token,
            page: b.page,
            op: "clear",
        });
        a.frame.send({
            folium: "storage",
            token: a.ticket.token,
            page: a.page,
            op: "set",
            name: "secret",
            value: "of a",
            path: "b.html",
            repo_id: repo,
        });
        a.write("get", "secret");
        await settled();

        expect(await api.artifactStorageGet(repo, "b.html", "secret")).toBe("of b");
        expect(await api.artifactStorageGet(repo, "a.html", "secret")).toBe("of a");
        expect(a.ticket.name).not.toContain("of b");
        expect(a.frame.window.postMessage).not.toHaveBeenCalled();
        a.bridge.close();
        b.bridge.close();
    });

    it("refuses more than 1 MB for one artifact with an error to the page", async () => {
        const half = "x".repeat(StorageBridge.LIMIT / 2);
        const { frame, write, bridge } = open("a.html", { first: half });

        write("set", "second", half);
        await settled();

        expect(await api.artifactStorageGet(repo, "a.html", "second")).toBeNull();
        expect(frame.window.postMessage).toHaveBeenCalledWith(
            { folium: "storage", error: "QuotaExceededError", name: "second" },
            "*",
        );
        // The room of a removed key is free again.
        write("remove", "first");
        write("set", "second", half);
        await settled();
        expect(await api.artifactStorageGet(repo, "a.html", "second")).toBe(half);
        bridge.close();
    });

    it("counts bytes, not characters", async () => {
        const { frame, write, bridge } = open("a.html");

        write("set", "wide", "\u20ac".repeat(StorageBridge.LIMIT / 2));
        await settled();

        expect(frame.window.postMessage).toHaveBeenCalled();
        bridge.close();
    });

    it("does nothing with a message of a wrong shape", async () => {
        const set = vi.spyOn(api, "artifactStorageSet");
        const clear = vi.spyOn(api, "artifactStorageClear");
        const { frame, ticket, write, bridge, page } = open("a.html", { kept: "1" });

        for (const data of [
            null,
            undefined,
            "clear",
            7,
            [],
            { folium: "storage" },
            { folium: "other", token: ticket.token, page, op: "clear" },
            { folium: "storage", page, op: "clear" },
            { folium: "storage", token: ticket.token, page, op: "drop" },
        ]) {
            frame.send(data);
        }
        write("set", "a");
        write("set", "a", 5);
        write("set", undefined, "x");
        write("remove");
        await settled();

        expect(set).not.toHaveBeenCalled();
        expect(clear).not.toHaveBeenCalled();
        bridge.close();
    });

    it("takes nothing from a page of the frame that has no token", async () => {
        const { frame, write, bridge } = open("a.html");

        write("set", "first", "1");
        // Another page of the frame: the same window, and no way to know the token.
        const page = "/token/a.html";
        frame.send({ folium: "storage", page, op: "set", name: "second", value: "2" });
        frame.send({ folium: "storage", page, token: null, op: "clear" });
        await settled();

        expect(await api.artifactStorageAll(repo, "a.html")).toEqual({ first: "1" });
        bridge.close();
    });

    it("takes nothing after it is closed, and still saves what came before", async () => {
        const { write, bridge } = open("a.html");

        write("set", "first", "1");
        write("set", "second", "2");
        bridge.close();
        write("set", "third", "3");
        await settled();

        expect(await api.artifactStorageAll(repo, "a.html")).toEqual({
            first: "1",
            second: "2",
        });
    });

    it("takes nothing from another page that has the token", async () => {
        await api.artifactStorageSet(repo, "a.html", "kept", "1");
        const { frame, ticket, bridge } = open("a.html", { kept: "1" });
        const forged = { folium: "storage", token: ticket.token };

        frame.send({ ...forged, page: "/token/b.html", op: "set", name: "kept", value: "of b" });
        frame.send({ ...forged, page: "/token/b.html", op: "clear" });
        frame.send({ ...forged, op: "clear" });
        await settled();

        expect(await api.artifactStorageAll(repo, "a.html")).toEqual({ kept: "1" });
        bridge.close();
    });

    it("holds a bounded queue for a page that writes and removes new names", async () => {
        const set = vi.spyOn(api, "artifactStorageSet");
        const { frame, write, bridge } = open("a.html");
        const long = "x".repeat(StorageBridge.LIMIT - 10);

        // A removed name still waits to be removed on disk, so only the queue grows.
        for (let turn = 0; turn < 50; turn++) {
            write("set", `${turn}${long}`, "");
            write("remove", `${turn}${long}`);
        }
        await settled();

        const sent = set.mock.calls.reduce((all, call) => all + call[2].length, 0);
        expect(sent).toBeLessThanOrEqual(2 * StorageBridge.LIMIT);
        expect(frame.window.postMessage).toHaveBeenCalledWith(
            expect.objectContaining({ error: "QuotaExceededError" }),
            "*",
        );
        // Room again once the queue is saved.
        write("set", "after", long);
        await settled();
        expect(await api.artifactStorageGet(repo, "a.html", "after")).toBe(long);
        bridge.close();
    });

    it("tells the page when a write was not saved", async () => {
        vi.spyOn(api, "artifactStorageSet").mockRejectedValue(new Error("disk"));
        const { frame, write, bridge } = open("a.html");

        write("set", "count", "1");
        await settled();

        expect(frame.window.postMessage).toHaveBeenCalledWith(
            { folium: "storage", error: "NotSaved", name: "count" },
            "*",
        );
        bridge.close();
    });
});
