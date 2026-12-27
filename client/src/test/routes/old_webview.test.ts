import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const page = readFileSync("src/app.html", "utf8");
const script = page.slice(page.indexOf("<script>") + "<script>".length, page.indexOf("</script>"));

class OldWebView {
    static start(layers: boolean, containers: boolean): string | undefined {
        vi.stubGlobal("CSSLayerBlockRule", layers ? class {} : undefined);
        vi.stubGlobal("CSS", { supports: () => containers });
        new Function(script)();
        return document.querySelector("[role=alert]")?.textContent;
    }
}

afterEach(() => {
    vi.unstubAllGlobals();
    document.querySelector("[role=alert]")?.remove();
    document.body.style.display = "";
});

describe("the start on an old WebView", () => {
    it.each([
        [false, true],
        [true, false],
    ])(
        "shows one message in place of the page (layers %s, containers %s)",
        (layers, containers) => {
            expect(OldWebView.start(layers, containers)).toContain(
                "Folium needs a newer Android System WebView.",
            );
            expect(document.body.style.display).toBe("none");
        },
    );

    it("leaves the page alone on a WebView that has both", () => {
        expect(OldWebView.start(true, true)).toBeUndefined();
        expect(document.body.style.display).toBe("");
    });
});
