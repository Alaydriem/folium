/** A formatted run: its opening mark is [from, open) and its closing mark [close, to). */
export interface FormatSpan {
    name: "StrongEmphasis" | "Emphasis" | "Strikethrough" | "InlineCode" | "Heading";
    from: number;
    open: number;
    close: number;
    to: number;
}
