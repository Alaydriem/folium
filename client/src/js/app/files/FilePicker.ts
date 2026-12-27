/** The file picker of the system. */
export class FilePicker {
    /** Gives no file after a cancel. */
    static pick(): Promise<File[]> {
        return new Promise((done) => {
            const input = document.createElement("input");
            input.type = "file";
            input.multiple = true;
            input.addEventListener("change", () => done(Array.from(input.files ?? [])));
            input.addEventListener("cancel", () => done([]));
            input.click();
        });
    }
}
