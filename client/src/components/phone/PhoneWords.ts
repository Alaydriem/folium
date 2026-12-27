import { NoteCounts } from "../../js/app/editor/NoteCounts";

export class PhoneWords {
    static label(text: string): string {
        const { words } = NoteCounts.of(text);
        return `${words.toLocaleString("en-US")} ${words === 1 ? "word" : "words"}`;
    }
}
