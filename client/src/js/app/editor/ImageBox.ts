/** The element of one image in a note, with what shows when it cannot be loaded. */
export class ImageBox {
    constructor(
        private readonly source: () => Promise<string>,
        private readonly alt: string,
        private readonly address: string,
        private readonly resized: () => void,
        // Given for a picture of HTML, which shows only its words when it fails.
        private readonly html: { title: string; width: string; height: string } | null = null,
    ) {}

    element(): HTMLElement {
        const box = document.createElement("span");
        box.className = this.html ? "cm-html-image" : "cm-image";
        if (this.html) box.style.width = this.html.width;
        this.#load(box);
        return box;
    }

    #load(box: HTMLElement): void {
        const image = document.createElement("img");
        image.alt = this.alt;
        // A drag of the image itself would carry a copy of its file.
        image.draggable = false;
        if (this.html?.title) image.title = this.html.title;
        if (this.html) image.style.height = this.html.height;
        image.onload = () => this.resized();
        image.onerror = () => this.#failed(box);
        box.replaceChildren(image);
        this.source().then(
            (url) => (image.src = url),
            () => this.#failed(box),
        );
    }

    #failed(box: HTMLElement): void {
        if (this.html) {
            box.textContent = this.alt;
            box.title = this.address;
            box.style.width = "";
            box.classList.add("cm-html-image-failed");
            this.resized();
            return;
        }
        const said = document.createElement("span");
        said.className = "cm-image-failed";
        const alt = document.createElement("span");
        alt.textContent = this.alt;
        const address = document.createElement("span");
        address.className = "cm-image-address";
        address.textContent = this.address;
        const again = document.createElement("button");
        again.type = "button";
        again.textContent = "Try again";
        again.addEventListener("click", () => this.#load(box));
        said.append(alt, address, again);
        box.replaceChildren(said);
        this.resized();
    }
}
