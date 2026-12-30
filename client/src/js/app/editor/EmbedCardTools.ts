/** The controls of the card of a page that change the note. */
export interface EmbedCardTools {
    // Makes a handle that moves the page of the element.
    grip: (element: HTMLElement) => void;
    onremove: () => void;
}
