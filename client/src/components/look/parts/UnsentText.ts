/** The words for files that are not on the server. */
export class UnsentText {
    static of(count: number): string {
        return count === 1 ? "1 change not sent" : `${count} changes not sent`;
    }
}
