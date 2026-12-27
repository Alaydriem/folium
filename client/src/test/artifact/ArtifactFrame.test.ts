import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import ArtifactFrame from "../../components/artifact/ArtifactFrame.svelte";
import { invokeCalls, mockInvoke } from "../tauri";

const PROPS = { repoId: "sample", path: "art/page.html", mode: "tab" } as const;

function answer(external = false, restart = false) {
    return { url: "about:blank", external, restart };
}

function refuse(): never {
    throw new Error("no");
}

describe("artifact frame", () => {
    it("gives the page scripts and nothing else", async () => {
        mockInvoke({ artifact_access: () => answer() });
        render(ArtifactFrame, { props: PROPS });
        const frame = await screen.findByTitle("page.html");
        expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
        expect(frame.getAttribute("allow")).toBeNull();
    });

    it("says that a page did not open, and tries again", async () => {
        mockInvoke({ artifact_access: refuse });
        render(ArtifactFrame, { props: PROPS });
        expect((await screen.findByRole("alert")).textContent).toContain("This page did not open.");
        expect(warn).toHaveBeenCalledWith("an artifact did not open", { repo_id: "sample" });

        mockInvoke({ artifact_access: () => answer() });
        await userEvent.click(screen.getByRole("button", { name: "Try again" }));

        expect(await screen.findByTitle("page.html")).toBeInTheDocument();
        expect(screen.queryByRole("alert")).toBeNull();
    });
});

describe("artifact frame storage", () => {
    it("gives the frame its stored data in its name, before the page loads", async () => {
        mockInvoke({
            artifact_access: () => answer(),
            artifact_storage_all: () => ({ count: "4" }),
        });
        render(ArtifactFrame, { props: PROPS });

        const frame = await screen.findByTitle("page.html");

        expect(frame.getAttribute("name")).toContain('["count","4"]');
    });

    it("shows the page with no name when the data cannot be read", async () => {
        mockInvoke({ artifact_access: () => answer(), artifact_storage_all: refuse });
        render(ArtifactFrame, { props: PROPS });

        const frame = await screen.findByTitle("page.html");

        expect(frame.getAttribute("name")).toBeNull();
    });
});

describe("artifact frame writes", () => {
    it("saves what the frame writes while it is there, and nothing after", async () => {
        mockInvoke({
            artifact_access: () => answer(),
            artifact_storage_all: () => ({}),
            artifact_storage_set: () => null,
        });
        const added = vi.spyOn(window, "addEventListener");
        const removed = vi.spyOn(window, "removeEventListener");
        const listening = (calls: unknown[][]) =>
            calls.filter(([type]) => type === "message").map(([, listener]) => listener);
        const shown = render(ArtifactFrame, { props: PROPS });
        const frame = (await screen.findByTitle("page.html")) as HTMLIFrameElement;
        const source = frame.contentWindow;
        const mark = "folium-storage:";
        const ticket = JSON.parse((frame.getAttribute("name") ?? "").slice(mark.length));
        const write = (value: string) => {
            const data = { folium: "storage", token: ticket.token, page: "blank", op: "set" };
            const event = new MessageEvent("message", { data: { ...data, name: "a", value } });
            Object.defineProperty(event, "source", { value: source });
            globalThis.dispatchEvent(event);
        };
        const saved = () => invokeCalls().filter((call) => call.cmd === "artifact_storage_set");

        write("1");
        await vi.waitFor(() => expect(saved()).toHaveLength(1));
        shown.unmount();
        write("2");
        await new Promise((done) => setTimeout(done, 0));

        expect(saved()).toHaveLength(1);
        // Nothing listens for the frame that is gone.
        expect(listening(removed.mock.calls)).toEqual(listening(added.mock.calls));
        added.mockRestore();
        removed.mockRestore();
    });
});

describe("artifact frame with external content", () => {
    async function shown(external = false, restart = false) {
        const settings = { device_name: "Desk", external_content: external };
        mockInvoke({
            artifact_access: () => answer(external, restart),
            artifact_storage_all: () => ({ count: "4" }),
            get_app_settings: () => settings,
            set_app_settings: () => ({ ...settings, external_content: true }),
        });
        render(ArtifactFrame, { props: PROPS });
        return (await screen.findByTitle("page.html")) as HTMLIFrameElement;
    }

    function tell(source: unknown, kind: string, host: unknown): void {
        const data = { folium: "external", kind, host };
        const event = new MessageEvent("message", { data });
        Object.defineProperty(event, "source", { value: source });
        globalThis.dispatchEvent(event);
    }

    const writes = () => invokeCalls().filter((call) => call.cmd === "set_app_settings");

    it("says nothing while the page asks for nothing", async () => {
        await shown();

        expect(screen.queryByRole("status")).toBeNull();
    });

    it("says in one line what was blocked, and changes no setting by itself", async () => {
        const frame = await shown();
        for (const host of ["cdn.example.com", "a.example.com:8443", "cdn.example.com", "b.test"])
            tell(frame.contentWindow, "blocked", host);

        const line = await screen.findByRole("status");

        expect(line.textContent).toContain("Blocked: cdn.example.com and 2 more");
        expect(screen.getAllByRole("status")).toHaveLength(1);
        expect(writes()).toEqual([]);
    });

    it("takes only a host, and only from its own frame", async () => {
        const frame = await shown();
        tell(window, "blocked", "other.example.com");
        for (const host of ["<b>x</b>", "a b", "x/y", "a".repeat(254), 7, "h:port"])
            tell(frame.contentWindow, "blocked", host);
        tell(frame.contentWindow, "gone", "cdn.example.com");
        await Promise.resolve();

        expect(screen.queryByRole("status")).toBeNull();
    });

    it("turns the setting on only when Allow is pressed", async () => {
        const frame = await shown();
        const restart = vi.fn();
        document.addEventListener("folium:external-content", restart, { once: true });
        tell(frame.contentWindow, "blocked", "cdn.example.com");

        await userEvent.click(await screen.findByRole("button", { name: "Allow" }));

        await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
        expect(writes()[0].args).toMatchObject({ settings: { external_content: true } });
        // The page is opened again.
        expect(await screen.findByTitle("page.html")).not.toBe(frame);
    });

    it("opens the page again when the setting changes, with an empty line", async () => {
        const frame = await shown();
        tell(frame.contentWindow, "blocked", "cdn.example.com");
        await screen.findByRole("status");

        document.body.dispatchEvent(new CustomEvent("folium:external-content", { bubbles: true }));

        await vi.waitFor(() => {
            expect(screen.getByTitle("page.html")).not.toBe(frame);
        });
        expect(screen.queryByRole("status")).toBeNull();
        // The page still gets its saved data.
        expect(screen.getByTitle("page.html").getAttribute("name")).toContain('["count","4"]');
    });

    it("does not say that a page loads what the old block of the window refuses", async () => {
        const frame = await shown(true, true);
        // Such a window gets the closed policy, which tells what it blocked.
        tell(frame.contentWindow, "blocked", "cdn.example.com");

        const line = await screen.findByRole("status");

        expect(line.textContent).toContain("Blocked until restart: cdn.example.com");
        expect(line.textContent).not.toContain("Loads from");
    });

    it("says what a page loads when the setting is on", async () => {
        const frame = await shown(true);
        tell(frame.contentWindow, "blocked", "plain.example.com");
        tell(frame.contentWindow, "loaded", "cdn.example.com");

        const line = await screen.findByRole("status");

        expect(line.textContent).toContain("Loads from cdn.example.com");
        expect(line.textContent).not.toContain("plain");
        expect(screen.queryByRole("button", { name: "Allow" })).toBeNull();
    });
});
