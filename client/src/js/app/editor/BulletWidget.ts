import { WidgetType } from "@codemirror/view";

export class BulletWidget extends WidgetType {
    eq(): boolean {
        return true;
    }

    toDOM(): HTMLElement {
        const bullet = document.createElement("span");
        bullet.className = "cm-bullet";
        bullet.textContent = "•";
        return bullet;
    }
}
