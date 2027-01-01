import type { ToastAction } from "./ToastAction";

export type { ToastAction } from "./ToastAction";

/**
 * One message that removes itself. It only says what just happened: a failure or a decision
 * needs something that stays.
 */
export class Toast {
    static readonly DURATION = 1700;
    // Long enough to read the message and reach the button.
    static readonly ACTION_DURATION = 6000;

    #host: () => HTMLElement;
    #element: HTMLElement | null = null;
    #timer: ReturnType<typeof setTimeout> | null = null;

    constructor(host: () => HTMLElement) {
        this.#host = host;
    }

    show(message: string, action?: ToastAction): void {
        this.#say(message, action ? Toast.ACTION_DURATION : Toast.DURATION, action);
    }

    // A message with no button that is too long to read in the usual time.
    tell(message: string): void {
        this.#say(message, Toast.ACTION_DURATION);
    }

    #say(message: string, stay: number, action?: ToastAction): void {
        const host = this.#host();
        if (this.#element?.parentElement !== host) {
            this.#element?.remove();
            this.#element = document.createElement("div");
            this.#element.className = "folium-toast";
            this.#element.setAttribute("role", "status");
            this.#element.setAttribute("aria-live", "polite");
            host.appendChild(this.#element);
        }
        this.#element.textContent = message;
        if (action) this.#element.appendChild(this.#button(action));
        requestAnimationFrame(() => this.#element?.classList.add("is-on"));
        if (this.#timer) clearTimeout(this.#timer);
        this.#timer = setTimeout(() => this.#hide(), stay);
    }

    destroy(): void {
        if (this.#timer) clearTimeout(this.#timer);
        this.#element?.remove();
        this.#element = null;
    }

    #button(action: ToastAction): HTMLButtonElement {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "folium-toast-action";
        button.textContent = action.label;
        // The focus stays in the text. A field that loses it can move the message before the
        // press is let go, and the press then misses the button.
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => {
            this.#hide();
            action.run();
        });
        return button;
    }

    // A hidden button must not stay in the Tab order.
    #hide(): void {
        this.#element?.classList.remove("is-on");
        this.#element?.querySelector("button")?.remove();
    }
}
