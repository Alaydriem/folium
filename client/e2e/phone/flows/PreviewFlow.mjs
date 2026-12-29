import { spawn } from "node:child_process";
import { PortPair } from "../../lib/PortPair.mjs";

// The list shows a real picture of each page, made in a process of its own. Folium keeps
// answering while a page blocks, a page reaches no server, and a picture that was lost with that
// process is made later.
export class PreviewFlow {
    name = "preview pictures";

    static PROCESS = "com.alaydriem.folium:pictures";
    static PROBE = 200;
    static SLOWEST = 1000;
    static QUIET = 4000;
    // Each takes 10 s or more.
    static WAIT = 90_000;

    static PLAIN = "Plain beds";
    static RED = "Red triangle";
    static SLOW = "Slow frost";

    async run(w) {
        const heard = [];
        const { listener, datagrams } = await PortPair.open((socket) => {
            socket.on("error", () => {});
            heard.push("a connection");
            socket.once("data", (data) => {
                heard.push(data.toString("latin1").split("\r\n")[0]);
                socket.end("HTTP/1.1 204 No Content\r\n\r\n");
            });
        });
        // WebRTC would ask over UDP, on the same port.
        datagrams.on("message", () => heard.push("a datagram"));
        try {
            const page = await this.three(w);
            await this.hostile(w, page, `10.0.2.2:${listener.address().port}`, heard);
            await this.closed(w, page);
            await this.long(w, page);
            await this.ended(w, page);
            await this.endless(w, page);
            w.sound();
        } finally {
            datagrams.close();
            listener.close();
        }
    }

    // Three pages, and three pictures.
    async three(w) {
        w.server.write(`${PreviewFlow.PLAIN}.html`, this.plain("#2f6b3c", "Plain beds"));
        w.server.write(`${PreviewFlow.RED}.html`, this.triangle());
        w.server.write(`${PreviewFlow.SLOW}.html`, this.slow("#27577a", "Slow frost"));
        const page = await w.phone.page();
        await page.invoke("sync_now", { repo_id: w.repo.id });
        const early = this.endAtStart(w);
        await page.press("Artifacts");
        const ended = await early;
        const before = await this.pictures(page, [
            PreviewFlow.PLAIN,
            PreviewFlow.RED,
            PreviewFlow.SLOW,
        ]);
        w.check(!before.some(Boolean), "the process ended after a picture");
        w.say(`ended ${PreviewFlow.PROCESS} as it started (${ended}), before the first picture`);
        let slowest = 0;
        let asked = 0;
        let again = false;
        const names = [PreviewFlow.PLAIN, PreviewFlow.RED, PreviewFlow.SLOW];
        const end = Date.now() + PreviewFlow.WAIT;
        for (;;) {
            const from = Date.now();
            const shown = await this.pictures(page, names);
            slowest = Math.max(slowest, Date.now() - from);
            asked++;
            if (shown.every(Boolean)) break;
            // The others have their picture, so the lost one has its answer. It is asked for
            // when the list is opened again.
            if (!again && shown.filter(Boolean).length === 2) {
                again = true;
                await this.reopen(page);
            }
            w.check(Date.now() < end, `no picture: ${names.filter((_, at) => !shown[at])}`);
            await w.sleep(PreviewFlow.PROBE);
        }
        w.check(slowest <= PreviewFlow.SLOWEST, `an answer of the page took ${slowest} ms`);
        w.say(`three pictures; ${asked} answers of the page, the slowest ${slowest} ms`);

        const red = await this.redPart(page, PreviewFlow.RED);
        w.check(red > 0.05, `red is ${(red * 100).toFixed(1)} % of the second picture`);
        const none = await this.redPart(page, PreviewFlow.PLAIN);
        w.check(none < 0.01, `red is ${(none * 100).toFixed(1)} % of the plain picture`);
        w.say(`red part of "${PreviewFlow.RED}": ${(red * 100).toFixed(1)} %`);
        await this.show(page, PreviewFlow.PLAIN);
        await w.sleep(500);
        w.picture("preview-list");
        return page;
    }

    // The list is left for a page and opened again, so that its cards ask for their pictures.
    async reopen(page) {
        await page.press(PreviewFlow.PLAIN);
        await page.until("the page in its frame", () =>
            page.evaluate(() => !!document.querySelector("iframe")?.checkVisibility()),
        );
        await page.press("Back");
    }

    // Ends the process of the pictures as soon as there is one. The loop runs on the emulator,
    // because one call over adb for each look would be too slow.
    endAtStart(w) {
        const wait = `until p=$(pidof ${PreviewFlow.PROCESS}); do sleep 0.02; done`;
        const script = `${wait}; run-as ${w.phone.package} kill -9 $p; echo $p`;
        const shell = spawn("adb", ["-s", w.phone.serial, "shell", script], { timeout: 60_000 });
        let out = "";
        shell.stdout.on("data", (part) => (out += part));
        return new Promise((done, failed) => {
            shell.on("error", failed);
            shell.on("close", (status) => {
                if (status === 0 && out.trim()) done(`process ${out.trim()}`);
                else failed(new Error(`the process of the pictures was not ended: ${status}`));
            });
        });
    }

    // A page reaches no WebRTC, neither itself nor in a frame that it writes. Each half of the
    // picture is green only when its own script ran and found none.
    async closed(w, page) {
        const name = "Green gate";
        const paint = `document.body.style.background = typeof RTCPeerConnection === "undefined" ? "#00a000" : "#ff0000";`;
        w.server.write(
            `${name}.html`,
            `<!doctype html><title>${name}</title>
<body style="margin:0;background:#222">
<iframe style="position:fixed;left:700px;top:0;width:700px;height:900px;border:0"
    srcdoc='<body style="margin:0;background:#222"><script>${paint}</script>'></iframe>
<script>${paint}</script>`,
        );
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await this.pictured(w, page, name);
        const { red, green } = await this.parts(page, name);
        const seen = `green ${(green * 100).toFixed(1)} %, red ${(red * 100).toFixed(1)} %`;
        w.check(green > 0.95 && red < 0.01, `WebRTC in a page: ${seen}`);
        w.say(`no WebRTC in the main frame or in a srcdoc frame: ${seen}`);
    }

    // A file that is much larger than binder and a pipe carry at once.
    async long(w, page) {
        const name = "Long seeds";
        const filler = `// ${"seed ".repeat(20)}\n`.repeat(20_000);
        w.server.write("long-seeds.js", `${filler}document.body.style.background = "#ff0000";\n`);
        w.server.write(
            `${name}.html`,
            `<!doctype html><title>${name}</title>
<body style="margin:0;background:#222"><script src="long-seeds.js"></script>`,
        );
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await this.pictured(w, page, name);
        const { red } = await this.parts(page, name);
        w.check(red > 0.95, `the last line of the long script did not run: red ${red}`);
        w.say(`a script of ${filler.length} bytes ran to its last line`);
    }

    // A page that asks a server in every way that it has. No request arrives.
    async hostile(w, page, host, heard) {
        const name = "Loud weeds";
        w.server.write(
            `${name}.html`,
            `${this.plain("#6b4d2f", name)}
<link rel="preconnect" href="http://${host}">
<link rel="dns-prefetch" href="http://${host}">
<img src="http://${host}/image.png" alt="">
<iframe srcdoc="<script>
const call = new RTCPeerConnection({ iceServers: [{ urls: 'stun:${host}' }] });
call.createDataChannel('a');
call.createOffer().then((offer) => call.setLocalDescription(offer));
</script>"></iframe>
<script>
fetch("http://${host}/fetch").catch(() => {});
window.open("http://${host}/window");
location.href = "http://${host}/go";
</script>`,
        );
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await this.pictured(w, page, name);
        await w.sleep(PreviewFlow.QUIET);
        w.check(heard.length === 0, `the server heard: ${heard}`);
        w.say("the page that asks a server has its picture, and the server heard nothing");
    }

    // Android ends the process of the pictures in the middle of one.
    async ended(w, page) {
        const name = "Long thaw";
        w.server.write(`${name}.html`, this.slow("#5a3a6e", name));
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await page.until(`the card ${name}`, () => this.show(page, name));
        await w.sleep(3000);
        const folium = w.phone.pid();
        const pictures = w.phone.tryAdb("shell", "pidof", PreviewFlow.PROCESS).stdout.trim();
        w.check(pictures, "no process of the pictures");
        w.check(!(await this.pictures(page, [name]))[0], "the picture was made already");
        w.phone.shell("run-as", w.phone.package, "kill", "-9", pictures);
        await w.sleep(3000);
        w.check(w.phone.pid() === folium, "Folium ended too");
        await page.evaluate(() => 1);
        w.check(!(await this.pictures(page, [name]))[0], "a picture from a process that ended");
        w.say(`ended ${PreviewFlow.PROCESS} during a picture, and Folium still runs`);

        await this.reopen(page);
        await this.pictured(w, page, name);
        w.say("the list opened again has the picture");
    }

    // A page that never finishes gets no picture, and the page after it gets one.
    async endless(w, page) {
        const name = "Endless hail";
        const next = "After hail";
        w.server.write(
            `${name}.html`,
            `${this.plain("#555", name)}<script>while (true) {}</script>`,
        );
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await page.until(`the card ${name}`, () => this.show(page, name));
        await w.sleep(1000);
        w.server.write(`${next}.html`, this.plain("#2d6a6a", next));
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await this.pictured(w, page, next);
        w.check(!(await this.pictures(page, [name]))[0], "a picture of a page that never ends");
        w.say(`"${name}" got no picture, and the page after it has one`);
    }

    async pictured(w, page, name) {
        await w.until(
            `the picture of ${name}`,
            async () => (await this.show(page, name)) && (await this.pictures(page, [name]))[0],
            PreviewFlow.WAIT,
        );
    }

    // Brings the card into view. True when there is one.
    show(page, name) {
        return page.evaluate((wanted) => {
            const card = document.querySelector(`[aria-label="${wanted}"]`);
            card?.scrollIntoView({ block: "nearest" });
            return !!card;
        }, name);
    }

    // For each name, whether its card shows a picture that loaded.
    pictures(page, names) {
        return page.evaluate(
            (wanted) =>
                wanted.map((name) => {
                    const image = document.querySelector(`[aria-label="${name}"] img`);
                    const loaded = image?.complete && image.naturalWidth > 0;
                    return !!loaded && image.src.includes("/preview/");
                }),
            names,
        );
    }

    async redPart(page, name) {
        return (await this.parts(page, name)).red;
    }

    // The parts of the card's picture that are red and green, as the screen shows it.
    async parts(page, name) {
        await this.show(page, name);
        await new Promise((done) => setTimeout(done, 500));
        const clip = await page.evaluate((wanted) => {
            const image = document.querySelector(`[aria-label="${wanted}"] img`);
            const { x, y, width, height } = image.getBoundingClientRect();
            return { x, y, width, height, scale: 1 };
        }, name);
        const { data } = await page.send("Page.captureScreenshot", { format: "png", clip });
        return page.evaluate(async (png) => {
            const bytes = Uint8Array.from(atob(png), (one) => one.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
            const context = canvas.getContext("2d");
            context.drawImage(bitmap, 0, 0);
            const { data: pixels } = context.getImageData(0, 0, bitmap.width, bitmap.height);
            let red = 0;
            let green = 0;
            for (let at = 0; at < pixels.length; at += 4) {
                const [r, g, b] = [pixels[at], pixels[at + 1], pixels[at + 2]];
                if (r > 170 && g < 80 && b < 80) red++;
                if (g > 120 && r < 80 && b < 80) green++;
            }
            const all = pixels.length / 4;
            return { red: red / all, green: green / all };
        }, data);
    }

    plain(color, title) {
        return `<!doctype html><title>${title}</title>
<body style="margin:0;background:${color};color:#eee;font:64px sans-serif"><h1 style="margin:48px">${title}</h1>`;
    }

    // Blocks before it draws.
    slow(color, title) {
        return `<!doctype html><title>${title}</title>
<body style="margin:0;background:#222;color:#eee;font:64px sans-serif">
<script>
const end = Date.now() + 10000;
while (Date.now() < end) {}
document.body.style.background = "${color}";
document.body.insertAdjacentHTML("beforeend", "<h1 style='margin:48px'>${title}</h1>");
</script>`;
    }

    triangle() {
        return `<!doctype html><title>${PreviewFlow.RED}</title>
<body style="margin:0;background:#222"><canvas width="1400" height="900" style="display:block"></canvas>
<script>
const gl = document.querySelector("canvas").getContext("webgl");
const part = (kind, source) => {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
};
const program = gl.createProgram();
gl.attachShader(program, part(gl.VERTEX_SHADER, "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }"));
gl.attachShader(program, part(gl.FRAGMENT_SHADER, "void main() { gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); }"));
gl.linkProgram(program);
gl.useProgram(program);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.9, -0.9, 0.9, -0.9, 0.0, 0.9]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
gl.clearColor(0.13, 0.13, 0.13, 1.0);
gl.clear(gl.COLOR_BUFFER_BIT);
gl.drawArrays(gl.TRIANGLES, 0, 3);
</script>`;
    }
}
