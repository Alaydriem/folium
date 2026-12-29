import type { Attachment } from "svelte/attachments";

/** Tells a card or a tile when it is in view, or close to it. */
export class InView {
    static watch(told: (seen: boolean) => void): Attachment<HTMLElement> {
        return (element) => {
            if (typeof IntersectionObserver === "undefined") {
                told(true);
                return;
            }
            const observer = new IntersectionObserver(
                (entries) => told(entries.some((entry) => entry.isIntersecting)),
                { rootMargin: "200px" },
            );
            observer.observe(element);
            return () => observer.disconnect();
        };
    }
}
