import { afterEach, describe, expect, it, vi } from "vitest";
import { PreviewQueue } from "../../js/app/artifact/PreviewQueue";

const settled = () => new Promise((done) => setTimeout(done, 0));

/** Takes pictures only when the test says so. */
class Camera {
    readonly asked: string[] = [];
    private readonly open: ((address: string | null) => void)[] = [];

    readonly take = (path: string) => {
        this.asked.push(path);
        return new Promise<string | null>((done) => this.open.push(done));
    };

    async finish(address: string | null): Promise<void> {
        this.open.shift()?.(address);
        await settled();
    }
}

function visibility(state: "visible" | "hidden"): void {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    document.dispatchEvent(new Event("visibilitychange"));
}

describe("PreviewQueue", () => {
    afterEach(() => vi.restoreAllMocks());

    function open() {
        const camera = new Camera();
        const given: [string, string][] = [];
        const queue = new PreviewQueue(camera.take, (path, address) => given.push([path, address]));
        return { camera, given, queue };
    }

    it("asks for one picture at a time, each page once", async () => {
        const { camera, given, queue } = open();

        queue.ask("a.html");
        queue.ask("b.html");
        queue.ask("a.html");
        expect(camera.asked).toEqual(["a.html"]);

        await camera.finish("address of a");
        expect(camera.asked).toEqual(["a.html", "b.html"]);
        await camera.finish(null);

        expect(given).toEqual([["a.html", "address of a"]]);
        queue.close();
    });

    it("asks for nothing more after the library closes", async () => {
        const { camera, given, queue } = open();
        queue.ask("a.html");
        queue.ask("b.html");

        queue.close();
        await camera.finish("late");
        queue.ask("c.html");

        expect(camera.asked).toEqual(["a.html"]);
        expect(given).toEqual([]);
    });

    it("waits while the app is in the background", async () => {
        const { camera, queue } = open();
        queue.ask("a.html");
        queue.ask("b.html");

        visibility("hidden");
        await camera.finish("a");
        expect(camera.asked).toEqual(["a.html"]);

        visibility("visible");
        expect(camera.asked).toEqual(["a.html", "b.html"]);
        queue.close();
    });

    it("goes on after a picture that failed", async () => {
        const take = vi.fn(async (path: string) => {
            if (path === "a.html") throw "no";
            return path;
        });
        const given: string[] = [];
        const queue = new PreviewQueue(take, (path) => given.push(path));

        queue.ask("a.html");
        queue.ask("b.html");
        await settled();

        expect(given).toEqual(["b.html"]);
        queue.close();
    });
});
