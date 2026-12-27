/** Made-up sample files for interface work. Path to content. */
export class FakeNotes {
    private static readonly TOPICS: Record<string, readonly string[]> = {
        Garden: [
            "Tomatoes",
            "Herbs",
            "Compost",
            "Watering",
            "Seed list",
            "Raised beds",
            "Pruning",
            "Frost dates",
            "Soil",
            "Harvest log",
        ],
        Kitchen: [
            "Bread",
            "Soup",
            "Pantry list",
            "Pickles",
            "Dough",
            "Spice mix",
            "Weekly meals",
            "Knife care",
            "Stock",
            "Jam",
        ],
        Workshop: [
            "Workbench",
            "Glue",
            "Sanding",
            "Wood list",
            "Shelf plan",
            "Sharpening",
            "Paint",
            "Clamps",
            "Screws",
            "Finish tests",
        ],
        "Travel/Spring": [
            "Packing",
            "Route",
            "Train times",
            "Rooms",
            "Budget",
            "Café list",
            "Museum days",
            "Maps",
            "Tickets",
            "Journal",
        ],
    };

    static readonly IMAGE_PATH = "Garden/.attachments/bed-plan.svg";
    static readonly ARTIFACT_PATH = "Workshop/Shelf calculator.html";

    static files(): Map<string, string> {
        const files = new Map<string, string>();
        for (const [folder, names] of Object.entries(FakeNotes.TOPICS)) {
            names.forEach((name, index) => {
                files.set(`${folder}/${name}.md`, FakeNotes.note(name, names, index));
            });
        }

        files.set(
            "Home.md",
            "# Home\n\nStart with [[Tomatoes]], [[Bread]], [[Workbench]] or [[Packing]].\n" +
                "A link with no note yet: [[Paint colours]].\n",
        );
        files.set(
            "Garden/Raised beds.md",
            "# Raised beds\n\n![[bed-plan.svg]]\n\n- [x] Cut the boards\n- [ ] Fill with [[Soil]]\n",
        );
        files.set(
            "Workshop/Shelf plan.md",
            "# Shelf plan\n\n![[Shelf calculator.html]]\n\nTake boards from the [[Wood list]].\n",
        );
        files.set("Kitchen/Herbs.md", "# Herbs\n\nDry them in a warm room.\n");
        files.set(FakeNotes.IMAGE_PATH, FakeNotes.image());
        files.set(FakeNotes.ARTIFACT_PATH, FakeNotes.artifact());
        return files;
    }

    private static note(name: string, names: readonly string[], index: number): string {
        const next = names[(index + 1) % names.length];
        const later = names[(index + 3) % names.length];
        return (
            `# ${name}\n\n` +
            `Some plain lines about ${name.toLowerCase()}, with **one bold part** and *one other*.\n\n` +
            `## Next\n\nRead [[${next}]] after this one. It also helps to check [[${later}|this note]].\n\n` +
            "| Item | Count |\n| --- | --- |\n| Jars | 4 |\n| Boxes | 2 |\n"
        );
    }

    private static image(): string {
        return (
            '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180">' +
            '<rect width="320" height="180" fill="#3a5a40"/>' +
            '<rect x="24" y="24" width="120" height="132" fill="#a98467"/>' +
            '<rect x="176" y="24" width="120" height="132" fill="#a98467"/></svg>'
        );
    }

    private static artifact(): string {
        return (
            "<!doctype html><title>Shelf calculator</title>" +
            '<body style="background:#222;color:#eee;font-family:sans-serif">' +
            "<h1>Shelf calculator</h1><p>Shelves: <input id=n type=number value=3></p>" +
            "<p id=out></p><script>" +
            "const show=()=>{out.textContent=`Boards: ${Number(n.value)+2}`};" +
            "n.oninput=show;show();</scr" +
            "ipt></body>"
        );
    }
}
