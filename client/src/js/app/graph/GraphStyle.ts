/** The colors and fonts of the picture, read from the tokens of one element. */
export class GraphStyle {
    readonly #style: CSSStyleDeclaration;
    readonly #values = new Map<string, string>();

    constructor(element: Element) {
        this.#style = getComputedStyle(element);
    }

    token(name: string): string {
        let value = this.#values.get(name);
        if (value === undefined) {
            value = this.#style.getPropertyValue(name).trim();
            this.#values.set(name, value);
        }
        return value;
    }
}
