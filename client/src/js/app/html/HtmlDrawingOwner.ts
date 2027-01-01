import type { HtmlLink } from "./HtmlLink";

/** What drawn HTML asks of the note that holds it. */
export interface HtmlDrawingOwner {
    // The address at which the page can show a picture.
    picture(target: string): Promise<string>;
    // Whether a link names a file that is not there.
    missing(raw: string): boolean;
    follow(link: HtmlLink, event: MouseEvent): void;
    // The drawing got another height.
    resized(): void;
}
