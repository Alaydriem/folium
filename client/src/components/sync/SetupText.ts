import type { SetupJob } from "../../js/app/SetupJob";
import { CloneText } from "../repos/CloneText";
import type { SetupFailure } from "../../js/bindings/SetupFailure";
import type { SyncState } from "../../js/bindings/SyncState";

/** The words and rules of the setup of sync. */
export class SetupText {
    static readonly TITLE = "Set up sync";
    static readonly CONNECTING = "Connecting";
    static readonly IN_SYNC = "In sync";
    static readonly SENDS_LATER = "The connection was lost. Folium sends the rest by itself.";
    static readonly NO_NAME = "Git needs your name and email address.";
    static readonly PHONE = "Use an address that starts with https:// on this device.";

    // Such an address uses the key of this PC.
    static ssh(address: string): boolean {
        return /^\s*(ssh:\/\/|git@)/i.test(address);
    }

    /**
     * The address as it may be kept, with no secret in it. The user name of an SSH address is
     * not one, and the key needs it.
     */
    static kept(address: string): string {
        const typed = address.trim();
        if (/^ssh:\/\//i.test(typed)) {
            return typed.replace(/^(ssh:\/\/[^/?#:@]*):[^/?#]*@/i, "$1@");
        }
        if (/^[^/@:]+@[^/@:]+:/.test(typed)) return typed;
        return CloneText.address(typed);
    }

    static web(address: string): boolean {
        return /^\s*https?:\/\//i.test(address);
    }

    static percent(done: number, total: number): number {
        return total ? Math.min(100, Math.floor((100 * done) / total)) : 0;
    }

    /** What a line about the notebook says because of a setup, or null. */
    static said(job: SetupJob | undefined, state: SyncState | undefined): string | null {
        if (!job) return null;
        if (!job.outcome) return SetupText.CONNECTING;
        return job.outcome.kind === "Done" && state?.kind === "Idle" ? SetupText.IN_SYNC : null;
    }

    static fault(failure: SetupFailure): { title: string; line: string } {
        const only = (title: string) => ({ title, line: "" });
        switch (failure.kind) {
            case "Token":
                if (failure.missing) return only("This server needs an access token.");
                return {
                    title: "The server refused this token.",
                    line: "Make a new token that may write to this repository, and paste it below.",
                };
            case "Unreachable":
                return {
                    title: `Folium cannot reach ${failure.host}.`,
                    line:
                        "Look at your network and at the address, then try again. " +
                        "Your notes are safe on this device.",
                };
            case "Occupied":
                return {
                    title: "There are already files at this address.",
                    line:
                        "Paste the address of an empty repository. " +
                        "If it is a notebook that you have already, clone it.",
                };
            case "NoRepository":
                return only("There is no repository at this address, or the token cannot see it.");
            case "Key":
                return only("The server did not take the key of this PC.");
            case "Certificate":
                return {
                    title: "The server's certificate is not trusted.",
                    line: "Check the remote address, or the certificate of the server.",
                };
            case "Address":
            case "Other":
                return only(failure.message);
        }
    }
}
