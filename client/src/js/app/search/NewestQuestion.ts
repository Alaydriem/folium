/**
 * Asks one question at a time. What is asked meanwhile waits, only the newest of it is asked, and
 * an answer to any older one is dropped.
 */
export class NewestQuestion<Question, Answer> {
    private newest: Question | null = null;
    private asking = false;

    constructor(
        private readonly answer: (question: Question) => Promise<Answer>,
        private readonly taken: (question: Question, answer: Answer) => void,
    ) {}

    // The question that an answer is wanted for. Null when none is.
    get wanted(): Question | null {
        return this.newest;
    }

    ask(question: Question): void {
        this.newest = question;
        if (!this.asking) void this.run();
    }

    drop(): void {
        this.newest = null;
    }

    private async run(): Promise<void> {
        this.asking = true;
        let asked: Question | null = null;
        try {
            while (this.newest && this.newest !== asked) {
                asked = this.newest;
                const answer = await this.answer(asked);
                if (this.newest === asked) this.taken(asked, answer);
            }
        } finally {
            this.asking = false;
        }
    }
}
