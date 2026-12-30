// The color that the rules in the page give to an element with a class of the code colors.
export class CodeColorProbe {
    static of(element: Element | undefined): string | undefined {
        const rules = [...document.querySelectorAll("style")]
            .map((one) => one.textContent)
            .join("");
        for (const name of element?.classList ?? []) {
            const found = new RegExp(`\\.${name}\\s*\\{[^}]*?color:\\s*([^;}]+)`).exec(rules);
            if (found) return found[1].trim();
        }
        return undefined;
    }
}
