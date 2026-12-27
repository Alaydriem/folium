import { WidgetType } from "@codemirror/view";

/** A character that stands for an entity, or an empty element with a class, such as a rule. */
export class TextWidget extends WidgetType {
    constructor(
        private readonly text: string,
        private readonly name: string,
    ) {
        super();
    }

    eq(other: TextWidget): boolean {
        return other.text === this.text && other.name === this.name;
    }

    toDOM(): HTMLElement {
        const element = document.createElement("span");
        element.className = this.name;
        element.textContent = this.text;
        return element;
    }

    ignoreEvent(): boolean {
        return false;
    }
}
