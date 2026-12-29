// Two fingers on the page. `adb shell input` has one finger only, so the touches go to the
// webview over its debugging port, which gives the page real pointer events.
export class Fingers {
    static STEPS = 10;

    constructor(world, page) {
        this.world = world;
        this.page = page;
    }

    send(type, points) {
        const touchPoints = points.map(([x, y], id) => ({ x, y, id }));
        return this.page.send("Input.dispatchTouchEvent", { type, touchPoints });
    }

    // The second finger lands `wait` ms after the first one, which drifted by `drift` px until
    // then. Then each goes `spread` px away from the other.
    async pinch(one, two, { wait = 80, drift = 0, spread = 60 } = {}) {
        const [dx, dy] = [two[0] - one[0], two[1] - one[1]];
        const length = Math.hypot(dx, dy) || 1;
        const [ux, uy] = [dx / length, dy / length];
        await this.send("touchStart", [one]);
        await this.world.sleep(wait / 2);
        const first = [one[0] + drift, one[1] + drift];
        if (drift) await this.send("touchMove", [first]);
        await this.world.sleep(wait / 2);
        await this.send("touchStart", [first, two]);
        for (let step = 1; step <= Fingers.STEPS; step++) {
            const far = (spread * step) / Fingers.STEPS;
            await this.send("touchMove", [
                [first[0] - ux * far, first[1] - uy * far],
                [two[0] + ux * far, two[1] + uy * far],
            ]);
            await this.world.sleep(30);
        }
        await this.send("touchEnd", []);
        await this.world.sleep(600);
    }

    // A finger can slide by `slide` px before it leaves the screen.
    async tap(at, slide = 0) {
        await this.send("touchStart", [at]);
        await this.world.sleep(60);
        if (slide) await this.send("touchMove", [[at[0] + slide, at[1]]]);
        await this.send("touchEnd", []);
        await this.world.sleep(800);
    }
}
