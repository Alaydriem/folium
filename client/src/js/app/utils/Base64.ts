/** Bytes as base64 text, for a command argument. A list of numbers is slow for a large file. */
export class Base64 {
    /** `fromCharCode` takes its input as arguments, and the stack limits how many. */
    private static readonly CHUNK = 0x8000;

    static encode(bytes: Uint8Array): string {
        const chunks: string[] = [];
        for (let start = 0; start < bytes.length; start += Base64.CHUNK) {
            chunks.push(String.fromCharCode(...bytes.subarray(start, start + Base64.CHUNK)));
        }
        return btoa(chunks.join(""));
    }
}
