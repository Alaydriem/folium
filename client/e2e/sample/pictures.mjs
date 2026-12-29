// Writes made-up pages and large pictures, for the check of the library pictures by eye, into an
// empty or new folder: node pictures.mjs <folder>
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

const target = process.argv[2];
if (!target || (existsSync(target) && readdirSync(target).length > 0)) {
    console.log("Give a folder that is new or empty.");
    process.exit(1);
}

const page = (title, script) => `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
    html, body { margin: 0; height: 100%; overflow: hidden; background: #171a19; }
    canvas { display: block; width: 100%; height: 100%; }
    h1 { position: fixed; top: 16px; left: 24px; margin: 0; font: 40px sans-serif; color: #eee; }
</style>
<h1>${title}</h1>
<canvas></canvas>
<script>
${script}
</script>
`;

// Nothing is drawn before the first animation frame: the canvas is not even sized before it.
const beans = `    const canvas = document.querySelector("canvas");
    function frame() {
        canvas.width = innerWidth;
        canvas.height = innerHeight;
        const g = canvas.getContext("2d");
        const w = canvas.width;
        const h = canvas.height;
        g.fillStyle = "#7fb2d9";
        g.fillRect(0, 0, w, h / 2);
        g.fillStyle = "#6b4a2f";
        g.fillRect(0, h / 2, w, h / 2);
        g.fillStyle = "#f2c14e";
        g.beginPath();
        g.arc(w * 0.8, h * 0.22, h * 0.13, 0, 7);
        g.fill();
        g.fillStyle = "#4f9d4a";
        for (let row = 0; row < 3; row++)
            for (let i = 0; i < 9; i++) {
                g.beginPath();
                g.arc(w * (0.08 + i * 0.105), h * (0.6 + row * 0.15), h * 0.05, 0, 7);
                g.fill();
            }
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);`;

// The context is made in the first frame too.
const pumpkins = `    const canvas = document.querySelector("canvas");
    let gl = null;
    function start() {
        canvas.width = innerWidth;
        canvas.height = innerHeight;
        gl = canvas.getContext("webgl");
        if (!gl) return;
        const shader = (type, source) => {
            const made = gl.createShader(type);
            gl.shaderSource(made, source);
            gl.compileShader(made);
            return made;
        };
        const program = gl.createProgram();
        gl.attachShader(program, shader(gl.VERTEX_SHADER,
            "attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }"));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER,
            "void main() { gl_FragColor = vec4(0.95, 0.5, 0.1, 1.0); }"));
        gl.linkProgram(program);
        gl.useProgram(program);
        const points = [];
        for (const [x, y] of [[-0.55, -0.35], [0, 0.15], [0.55, -0.35]])
            for (let i = 0; i < 24; i++) {
                const a = (i / 24) * Math.PI * 2;
                const b = ((i + 1) / 24) * Math.PI * 2;
                points.push(x, y, x + Math.cos(a) * 0.22, y + Math.sin(a) * 0.3,
                    x + Math.cos(b) * 0.22, y + Math.sin(b) * 0.3);
            }
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
        const at = gl.getAttribLocation(program, "at");
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    }
    function frame() {
        if (!gl) start();
        if (!gl) return;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0.13, 0.32, 0.16, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 216);
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);`;

const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
};

// `color` gives the color of one pixel. A grain in small squares keeps the file over 200 KB.
const png = (width, height, color) => {
    const stride = 1 + width * 3;
    const rows = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const [r, g, b, marked] = color(x, y);
            const cell = Math.imul((x >> 3) + 1, 73856093) ^ Math.imul((y >> 3) + 1, 19349663);
            const grain = marked ? 0 : (Math.imul(cell, 2654435761) >>> 27) - 16;
            const at = y * stride + 1 + x * 3;
            rows[at] = Math.min(255, Math.max(0, r + grain));
            rows[at + 1] = Math.min(255, Math.max(0, g + grain));
            rows[at + 2] = Math.min(255, Math.max(0, b + grain));
        }
    }
    const head = Buffer.alloc(13);
    head.writeUInt32BE(width, 0);
    head.writeUInt32BE(height, 4);
    head[8] = 8;
    head[9] = 2;
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", head),
        chunk("IDAT", deflateSync(rows)),
        chunk("IEND", Buffer.alloc(0)),
    ]);
};

const circle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 < r * r;

// A wide card cuts the left and right of this picture, so the corner marks are wide.
const garden = (x, y) => {
    const left = x < 1300;
    const right = x >= 7680 - 1300;
    if (y < 700 && left) return [220, 40, 40, true];
    if (y < 700 && right) return [250, 215, 30, true];
    if (y >= 4320 - 700 && left) return [40, 90, 230, true];
    if (y >= 4320 - 700 && right) return [245, 245, 245, true];
    if (circle(x, y, 3840, 1100, 500)) return [250, 180, 60];
    if (y < 2200) return [130, 180, 220];
    if (circle(x % 640, y % 520, 320, 260, 150)) return [70, 150, 65];
    return [110, 75, 48];
};

// The card shows the top of a tall picture: a red flower at the top, a blue pot at the bottom.
const pole = (x, y) => {
    if (circle(x, y, 700, 350, 250)) return [220, 40, 60, true];
    if (y > 5400 && x > 350 && x < 1050) return [40, 90, 230, true];
    if (x > 660 && x < 740) return [150, 110, 70];
    if (circle(x, y % 500, 700 + (Math.floor(y / 500) % 2 ? 190 : -190), 250, 150))
        return [70, 150, 65];
    return [205, 225, 235];
};

const files = {
    "Artifacts/Checks/Bean rows.html": page("Bean rows", beans),
    "Artifacts/Checks/Pumpkin patch.html": page("Pumpkin patch", pumpkins),
    "Artifacts/Checks/Whole garden.png": png(7680, 4320, garden),
    "Artifacts/Checks/Bean pole.png": png(1400, 6000, pole),
    "Welcome.md": "# Test garden\n\nMade-up pages and pictures, to check the library by eye.\n",
};
// Many more pages, so that the pictures take about a minute and one can act in the middle of it.
for (let n = 1; n <= 20; n++) {
    const name = `Waiting bed ${String(n).padStart(2, "0")}`;
    files[`Artifacts/Waiting/${name}.html`] = page(name, beans);
}
for (const [name, content] of Object.entries(files)) {
    const file = join(target, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
}
console.log(`Wrote ${Object.keys(files).length} files.`);
