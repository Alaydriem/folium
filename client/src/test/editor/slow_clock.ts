import { vi } from "vitest";

/**
 * Runs with a clock that jumps at each look, so that the parser of a note stops after its first
 * block, as on a slow phone. With a very long jump it never gets to the end.
 */
export class SlowClock {
    static async run<T>(work: () => T | Promise<T>, jump = 30): Promise<T> {
        let now = Date.now();
        const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += jump));
        try {
            return await work();
        } finally {
            clock.mockRestore();
        }
    }
}
