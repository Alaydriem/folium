// The part of the desktop window that the page draws controls for.
export interface WindowPort {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    // The window follows the mouse until its button is let go.
    startDragging(): Promise<void>;
    close(): Promise<void>;
    destroy(): Promise<void>;
    // Ends Folium and starts it again.
    restart(): Promise<void>;
    // The window stays open while the handler runs, and after it until `destroy`.
    onCloseRequested(handler: () => Promise<void>): Promise<() => void>;
}
