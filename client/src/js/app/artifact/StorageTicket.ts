/** What one artifact frame gets with its page: its stored data and the word it writes with. */
export interface StorageTicket {
    /** Only the first document of the frame knows it. */
    readonly token: string;
    /** The address of the page that the data is for. */
    readonly page: string;
    /** For the `name` of the frame element, which the page's window starts with. */
    readonly name: string;
    readonly data: Record<string, string>;
}
