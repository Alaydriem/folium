// The dots that the graph of the screen that shows has drawn in the color of a token.
export class GraphDots {
    static count(page, colors) {
        return page.locator(".screen:not([hidden]) div.pane canvas").evaluate((canvas, names) => {
            const { width, height } = canvas;
            const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
            const style = getComputedStyle(canvas);
            const found = {};
            for (const name of names) {
                const hex = style.getPropertyValue(`--color-${name}`).trim();
                const wanted = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
                const mask = new Uint8Array(width * height);
                for (let at = 0; at < mask.length; at++) {
                    mask[at] = wanted.every((value, c) => Math.abs(data[at * 4 + c] - value) < 4);
                }
                let dots = 0;
                for (let start = 0; start < mask.length; start++) {
                    if (!mask[start]) continue;
                    let size = 0;
                    const next = [start];
                    mask[start] = 0;
                    while (next.length) {
                        const at = next.pop();
                        size++;
                        for (const to of [at - 1, at + 1, at - width, at + width]) {
                            if (!mask[to]) continue;
                            mask[to] = 0;
                            next.push(to);
                        }
                    }
                    // Smaller spots are the edge of something else.
                    if (size >= 12) dots++;
                }
                found[name] = dots;
            }
            return found;
        }, colors);
    }
}
