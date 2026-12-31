/** A file that is in no notebook. All that is off for such a file is decided by this. */
export class OutsideFile {
    // As Rust makes the ids of these places.
    private static readonly START = "outside:";

    static is(repoId: string): boolean {
        return repoId.startsWith(OutsideFile.START);
    }
}
