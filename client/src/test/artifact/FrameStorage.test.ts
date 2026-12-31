// The storage that the frame script gives an artifact. The script lives in the Rust source.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { StorageBridge } from "../../js/app/artifact/StorageBridge";

const source = readFileSync("src-tauri/src/services/artifacts/guard.rs", "utf8");
const script = source.split('FRAME_SCRIPT: &str = r#"')[1].split('"#;')[0];

interface Frame {
    name: string;
    parent: unknown;
    top: unknown;
    localStorage: Storage & Record<string, unknown>;
    sessionStorage: Storage;
    addEventListener(type: string, listener: () => void): void;
}

const PAGE = "/token/page.html";

/** What `StorageBridge` gives for the page. */
const ticketOf = (data: Record<string, string>) =>
    StorageBridge.ticket(`http://artifact.localhost${PAGE}`, data);

/**
 * Runs the script as a new document of a frame does, with `name` as its window name. A nested
 * frame has a parent that is not the top window.
 */
function load(name: string, path = PAGE, nested = false) {
    const post = vi.fn();
    const events = new EventTarget();
    // What the script listens for, with the phase of each listener.
    const heard: { type: string; listener: (event: unknown) => void; capture: unknown }[] = [];
    const top = {};
    const parent = { postMessage: post };
    const frame = {
        name,
        parent,
        top: nested ? top : parent,
        addEventListener: (type: string, listener: () => void, capture?: unknown) => {
            heard.push({ type, listener, capture });
            events.addEventListener(type, listener);
        },
    } as unknown as Frame;
    new Function("window", "self", "location", script)(
        frame,
        { origin: "null" },
        { hostname: "artifact.localhost", protocol: "http:", pathname: path },
    );
    const leave = () => events.dispatchEvent(new Event("beforeunload"));
    return { frame, post, storage: frame.localStorage, leave, heard };
}

describe("the storage of an artifact frame", () => {
    it("has the data before any script of the page", () => {
        const ticket = ticketOf({ count: "7", "</script>": "<!--" });
        const { frame, storage } = load(ticket.name);

        expect(storage.getItem("count")).toBe("7");
        expect(storage.getItem("</script>")).toBe("<!--");
        expect(storage.getItem("none")).toBeNull();
        expect(storage.length).toBe(2);
        expect(frame.name).toBe("");
    });

    it("behaves like Storage", () => {
        const { storage } = load(ticketOf({}).name);

        storage.setItem("a", 1 as unknown as string);
        storage.b = true;
        storage["__proto__x"] = null;
        expect(storage.getItem("a")).toBe("1");
        expect(storage.b).toBe("true");
        expect(storage["__proto__x"]).toBe("null");
        expect(storage.key(0)).toBe("a");
        expect(storage.key(9)).toBeNull();
        expect(Object.keys(storage)).toEqual(["a", "b", "__proto__x"]);
        expect("a" in storage).toBe(true);
        delete storage.b;
        storage.removeItem("__proto__x");
        expect(storage.length).toBe(1);
        expect(JSON.parse(JSON.stringify(storage))).toEqual({ a: "1" });
        expect(typeof storage.getItem).toBe("function");
        storage.clear();
        expect(storage.length).toBe(0);
    });

    it("sends each change out, with its token", () => {
        const ticket = ticketOf({ old: "1" });
        const { storage, post } = load(ticket.name);

        storage.setItem("a", "b");
        storage.setItem("a", "b");
        storage.removeItem("old");
        storage.removeItem("never there");
        storage.clear();

        expect(post.mock.calls.map(([message]) => message)).toEqual([
            {
                folium: "storage",
                token: ticket.token,
                page: PAGE,
                op: "set",
                name: "a",
                value: "b",
            },
            { folium: "storage", token: ticket.token, page: PAGE, op: "remove", name: "old" },
            { folium: "storage", token: ticket.token, page: PAGE, op: "clear" },
        ]);
    });

    it("throws QuotaExceededError when full", () => {
        const { storage, post } = load(ticketOf({}).name);
        storage.setItem("a", "x".repeat(StorageBridge.LIMIT - 1));

        expect(() => storage.setItem("b", "y")).toThrowError(
            expect.objectContaining({ name: "QuotaExceededError" }),
        );
        expect(storage.getItem("b")).toBeNull();
        expect(post).toHaveBeenCalledTimes(1);
    });

    it("keeps the session storage in memory only", () => {
        const { frame, post } = load(ticketOf({}).name);

        frame.sessionStorage.setItem("a", "1");

        expect(frame.sessionStorage.getItem("a")).toBe("1");
        expect(post).not.toHaveBeenCalled();
    });

    it("sends nothing from a page that was not given the data", () => {
        const { storage, post, frame } = load("a name of its own");

        storage.setItem("a", "1");

        expect(storage.getItem("a")).toBe("1");
        expect(post).not.toHaveBeenCalled();
        expect(frame.name).toBe("a name of its own");
    });

    it("keeps its data over a reload of the same page", () => {
        const ticket = ticketOf({ kept: "1" });
        const first = load(ticket.name);
        first.storage.setItem("lang", "fr");

        first.leave();
        // A handler of the page that runs while it leaves.
        first.storage.setItem("late", "2");
        const again = load(first.frame.name);

        expect(again.frame.name).toBe("");
        expect(JSON.parse(JSON.stringify(again.storage))).toEqual({
            kept: "1",
            lang: "fr",
            late: "2",
        });
        again.storage.setItem("more", "3");
        expect(again.post).toHaveBeenCalledWith(
            {
                folium: "storage",
                token: ticket.token,
                page: PAGE,
                op: "set",
                name: "more",
                value: "3",
            },
            "*",
        );
    });

    it("gives another page of the folder nothing to read and no way to write", () => {
        const first = load(ticketOf({ secret: "1" }).name);
        first.leave();

        const other = load(first.frame.name, "/token/other.html");

        expect(other.frame.name).toBe("");
        expect(other.storage.getItem("secret")).toBeNull();
        other.storage.setItem("secret", "changed");
        other.storage.clear();
        other.leave();
        expect(other.post).not.toHaveBeenCalled();
        expect(other.frame.name).toBe("");
    });

    it("gives a frame inside a frame no storage and leaves its name", () => {
        const name = ticketOf({ secret: "1" }).name;

        const { frame } = load(name, PAGE, true);

        expect(frame.localStorage).toBeUndefined();
        expect(frame.name).toBe(name);
    });

    it("sends the path that it started on, also after the page changes its address", () => {
        const ticket = ticketOf({});
        // A forged name can point another page of the folder at the token of this one.
        const forged = ticket.name.replace("/token/page.html", "/token/other.html");

        const other = load(forged, "/token/other.html");
        other.storage.setItem("a", "1");

        expect(other.post).toHaveBeenCalledWith(
            expect.objectContaining({ page: "/token/other.html" }),
            "*",
        );
    });
});

describe("a press in an artifact frame", () => {
    const listener = (heard: ReturnType<typeof load>["heard"]) =>
        heard.filter((one) => one.type === "pointerdown");

    it("tells the app of it, before the page can stop it, and of nothing else", () => {
        const { heard, post } = load("");
        const [press] = listener(heard);

        expect(press.capture).toBe(true);
        press.listener({ isTrusted: true, clientX: 4, key: "secret" });

        expect(post.mock.calls).toEqual([[{ folium: "press" }, "*"]]);
    });

    it("says nothing of a press that a script made", () => {
        const { heard, post } = load("");

        listener(heard)[0].listener({ isTrusted: false });

        expect(post).not.toHaveBeenCalled();
    });

    it("says nothing from a frame inside a frame", () => {
        const { heard } = load("", PAGE, true);

        expect(listener(heard)).toHaveLength(0);
    });
});
