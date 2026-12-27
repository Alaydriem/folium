/** Stands for a 2D context. It keeps each call, and a letter is 6 px wide. */
export class RecordingCanvas {
    readonly drawn: {
        call: string;
        args: number[];
        text: string;
        fill: string;
        stroke: string;
        alpha: number;
        font: string;
    }[] = [];
    readonly context: CanvasRenderingContext2D;

    constructor() {
        const state: Record<string, unknown> = { globalAlpha: 1 };
        this.context = new Proxy(state, {
            get: (target, name: string) => {
                if (name in target) return target[name];
                if (name === "measureText") return (text: string) => ({ width: text.length * 6 });
                return (...args: unknown[]) => {
                    this.drawn.push({
                        call: name,
                        args: args.filter((arg) => typeof arg === "number"),
                        text: typeof args[0] === "string" ? args[0] : "",
                        fill: String(target.fillStyle),
                        stroke: String(target.strokeStyle),
                        alpha: Number(target.globalAlpha),
                        font: String(target.font),
                    });
                };
            },
        }) as unknown as CanvasRenderingContext2D;
    }

    calls(call: string): RecordingCanvas["drawn"] {
        return this.drawn.filter((one) => one.call === call);
    }
}
