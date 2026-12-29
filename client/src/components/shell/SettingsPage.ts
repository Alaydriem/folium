import type { SettingsPart } from "./SettingsPart";

// What the settings show: the page of one notebook, or with no id the page of this device.
export interface SettingsPage {
    repoId: string | null;
    part?: SettingsPart;
}
