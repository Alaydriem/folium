import type { PhonePlace } from "./PhonePlace";

/** The places that a phone went through, oldest first. The files of the repo are under all. */
export class PhoneStack {
    static readonly MOST = 50;

    private places: PhonePlace[] = [{ view: "files" }];

    get top(): PhonePlace {
        return this.places[this.places.length - 1];
    }

    get canBack(): boolean {
        return this.places.length > 1;
    }

    static key(place: PhonePlace): string {
        if (place.view === "files" && place.at) {
            return `files\n${place.at.repoId}\n${place.at.path}`;
        }
        if (place.view !== "screen") return place.view;
        const { kind, repoId, path, entry, side } = place.target;
        return `${kind}\n${repoId}\n${path ?? ""}\n${entry ?? ""}\n${side ?? ""}`;
    }

    get under(): PhonePlace {
        return this.places[Math.max(0, this.places.length - 2)];
    }

    has(place: PhonePlace): boolean {
        const key = PhoneStack.key(place);
        return this.places.some((kept) => PhoneStack.key(kept) === key);
    }

    visit(place: PhonePlace): void {
        if (PhoneStack.key(place) === PhoneStack.key(this.top)) return;
        this.places.push(place);
        if (this.places.length > PhoneStack.MOST) this.places.splice(1, 1);
    }

    // Puts a place where the top one is, so that back passes over that one.
    replace(place: PhonePlace): void {
        this.places[this.places.length - 1] = place;
    }

    // The place before this one, or null when there is none.
    back(): PhonePlace | null {
        if (!this.canBack) return null;
        this.places.pop();
        return this.top;
    }
}
