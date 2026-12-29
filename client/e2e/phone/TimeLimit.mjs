// The longest time that one piece of work can take before it counts as stuck.
export class TimeLimit {
    static async run(ms, work) {
        let timer;
        const over = new Promise((_, failed) => {
            timer = setTimeout(() => failed(new Error(`stuck: not done in ${ms / 1000} s`)), ms);
        });
        try {
            return await Promise.race([work(), over]);
        } finally {
            clearTimeout(timer);
        }
    }
}
