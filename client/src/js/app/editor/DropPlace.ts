/**
 * Where a link goes: a range of the text, above the text, or below it. With `ownLine` every link
 * goes on a line of its own, not only an embed. With `after` the text of the range stays, and the
 * link goes behind it.
 */
export type DropPlace =
    { from: number; to: number; ownLine?: boolean; after?: boolean } | "start" | "end";
