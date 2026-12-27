/** A sentence of a note as a reader sees it, without the signs that start its line. */
export class SentenceText {
    private static readonly LEAD = /^\s*(?:>\s*|#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?)+/;

    static clean(sentence: string): string {
        return sentence.replace(SentenceText.LEAD, "");
    }
}
