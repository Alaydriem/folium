import type { Snippet } from "svelte";

export interface PanelRequest {
    // The name of the dialog for a screen reader.
    label: string;
    content: Snippet;
    onclose?: () => void;
    // Where the content draws its own card, in the pixels of the window. A sheet ignores it.
    point?: { x: number; y: number };
    // The content draws its own card, in the place of the usual one.
    bare?: boolean;
    // The content is the card of a question: in the middle, or at the bottom of a narrow window.
    ask?: boolean;
    // A card that is narrower than usual, as a CSS value. A sheet ignores it.
    width?: string;
    // A whole page where the app is narrow, also when it became narrow after the panel opened.
    page?: boolean;
}
