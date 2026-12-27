import type { PhonePlace } from "./PhonePlace";

export interface PhoneState {
    place: PhonePlace;
    // The place that back goes to, which shows behind a sheet.
    under: PhonePlace;
    canBack: boolean;
    // Something lies over the place, which back closes first.
    covered: boolean;
}
