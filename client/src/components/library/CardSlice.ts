// The cards from `from` up to `to` are in the page. `before` and `after` are the heights of the
// rows that are left out.
export interface CardSlice {
    from: number;
    to: number;
    before: number;
    after: number;
}
