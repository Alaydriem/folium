import crypto from "node:crypto";
import zlib from "node:zlib";

// Made-up picture files over the size from which a card shows a small copy.
export class LargePictures {
    static LIMIT = 200 * 1024;

    // A PNG of one colour with a little grain, so that the file stays large. With `clear`,
    // the right half is see-through.
    static png(width, height, [red, green, blue], { clear = false, grain = 1 } = {}) {
        const depth = clear ? 4 : 3;
        const stride = width * depth + 1;
        const raw = Buffer.alloc(stride * height);
        const noise = crypto.randomBytes(65_536);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const at = y * stride + 1 + x * depth;
                const lift = x % grain ? 0 : noise[(x * 31 + y * 1009) % noise.length] % 16;
                raw[at] = red + lift;
                raw[at + 1] = green + lift;
                raw[at + 2] = blue + lift;
                if (clear) raw[at + 3] = x < width / 2 ? 255 : 0;
            }
        }
        const header = Buffer.alloc(13);
        header.writeUInt32BE(width, 0);
        header.writeUInt32BE(height, 4);
        header.set([8, clear ? 6 : 2, 0, 0, 0], 8);
        return Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            LargePictures.chunk("IHDR", header),
            LargePictures.chunk("IDAT", zlib.deflateSync(raw, { level: 1 })),
            LargePictures.chunk("IEND", Buffer.alloc(0)),
        ]);
    }

    static chunk(type, data) {
        const body = Buffer.concat([Buffer.from(type), data]);
        const out = Buffer.alloc(body.length + 8);
        out.writeUInt32BE(data.length, 0);
        body.copy(out, 4);
        out.writeUInt32BE(zlib.crc32(body), body.length + 4);
        return out;
    }

    // A green drawing with a script that turns it red and asks `host`, and a picture from there.
    static svg(host) {
        const filler = `<!-- ${"thyme ".repeat(LargePictures.LIMIT / 5)} -->`;
        return `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="900" viewBox="0 0 1400 900">
${filler}
<rect id="bed" width="1400" height="900" fill="#2f8f4e"/>
<circle cx="700" cy="450" r="260" fill="#d9c27a"/>
<image href="http://${host}/outside.png" width="100" height="100"/>
<script>document.getElementById("bed").setAttribute("fill", "#ff0000"); fetch("http://${host}/script").catch(() => {});</script>
</svg>`;
    }

    // A card title for each file, and the file. The last one is not a picture at all.
    static files(host) {
        return {
            "Clay pots.png": LargePictures.png(1600, 1000, [176, 88, 56]),
            "Glass cloche.png": LargePictures.png(1600, 1000, [64, 120, 190], { clear: true }),
            "Bed plan.svg": LargePictures.svg(host),
            "Torn label.png": crypto.randomBytes(300 * 1024),
        };
    }

    // What the card with this title shows now. Runs in the page.
    static card = (title) => {
        const card = document.querySelector(`[aria-label="${title}"]`);
        if (!card) return null;
        card.scrollIntoView({ block: "nearest" });
        const image = card.querySelector("img");
        return {
            copy: !!image && image.src.includes("/preview/"),
            width: image?.complete ? image.naturalWidth : 0,
            drawing: !image && !!card.querySelector("svg"),
        };
    };
}
