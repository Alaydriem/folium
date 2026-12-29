import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { PhonePage } from "./PhonePage.mjs";

// Folium on an emulator, driven over adb. It refuses any real phone.
export class Phone {
    static PACKAGE = "com.alaydriem.folium";
    static PORT = Number(process.env.FOLIUM_PHONE_PORT ?? 9351);

    constructor(serial) {
        if (!serial?.startsWith("emulator-")) {
            throw new Error(`not an emulator: ${serial ?? "no serial"}`);
        }
        this.serial = serial;
        this.current = null;
    }

    get package() {
        return Phone.PACKAGE;
    }

    // The emulator that runs, when there is exactly one.
    static only() {
        const listed = spawnSync("adb", ["devices"], { encoding: "utf8" }).stdout ?? "";
        const found = [...listed.matchAll(/^(emulator-\d+)\s+device$/gm)].map(([, name]) => name);
        if (found.length !== 1) {
            throw new Error(`one emulator must run, and there are ${found.length}`);
        }
        return new Phone(found[0]);
    }

    adb(...args) {
        const done = this.tryAdb(...args);
        if (done.status !== 0) {
            throw new Error(`adb ${args.join(" ")}: ${done.stdout}${done.stderr}`);
        }
        return done.stdout;
    }

    tryAdb(...args) {
        return spawnSync("adb", ["-s", this.serial, ...args], {
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
            timeout: 180_000,
        });
    }

    shell(...args) {
        return this.adb("shell", ...args);
    }

    // Keeps the data of the app that is there.
    install(apk) {
        this.adb("install", "-r", apk);
    }

    // Folium as after its first install. Only its own data on the emulator goes.
    clear() {
        this.leavePage();
        this.shell("pm", "clear", Phone.PACKAGE);
    }

    open() {
        this.shell("am", "start", "-W", "-n", `${Phone.PACKAGE}/.MainActivity`);
    }

    home() {
        this.key("KEYCODE_HOME");
    }

    back() {
        this.key("KEYCODE_BACK");
    }

    lock() {
        this.key("KEYCODE_SLEEP");
    }

    unlock() {
        this.key("KEYCODE_WAKEUP");
        this.shell("wm", "dismiss-keyguard");
    }

    key(name) {
        this.shell("input", "keyevent", name);
    }

    // An emulator has no lock screen until this is on.
    lockScreen(on) {
        this.shell("locksettings", "set-disabled", String(!on));
    }

    locked() {
        return /mDreamingLockscreen=true|isKeyguardShowing=true|mKeyguardShowing=true/.test(
            this.shell("dumpsys", "window"),
        );
    }

    awake() {
        return this.shell("dumpsys", "power").includes("mWakefulness=Awake");
    }

    // Whether the app has the screen. A dark screen still names the last app, and an app that starts
    // is named before its process is there.
    shown() {
        if (!this.awake() || !this.pid()) return false;
        const listed = this.shell("dumpsys", "activity", "activities");
        return /ResumedActivity[^\n]*com\.alaydriem\.folium\//.test(listed);
    }

    // What Android has on the screen now. Its tool can end with an error although it wrote the file,
    // so the old file goes first and only a missing new one is a failure.
    screen() {
        const file = "/sdcard/window.xml";
        this.shell("rm", "-f", file);
        try {
            this.shell("uiautomator", "dump", file);
        } catch {
            // The next line fails when nothing was written.
        }
        return this.shell("cat", file);
    }

    // Android's own screens are not in the page. This gives the middle of what shows these words.
    find(words) {
        const nodes = this.screen().match(/<node [^>]*>/g) ?? [];
        const node = nodes.find((one) => words.test(one.match(/ text="([^"]*)"/)?.[1] ?? ""));
        const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)?.slice(1);
        if (!bounds) return null;
        const [left, top, right, bottom] = bounds.map(Number);
        return [Math.round((left + right) / 2), Math.round((top + bottom) / 2)];
    }

    tap([x, y]) {
        this.shell("input", "tap", String(x), String(y));
    }

    // The texts of the notifications of Folium that are there now.
    notices() {
        const all = this.shell("dumpsys", "notification", "--noredact");
        const list = all.split("Notification List:")[1]?.split(/\n  \n|\n {2}[A-Z]/)[0] ?? "";
        return list
            .split("NotificationRecord(")
            .filter((one) => one.includes(`pkg=${Phone.PACKAGE} `))
            .map((one) => one.match(/android\.text=\w+ \((.*)\)/)?.[1] ?? "no text");
    }

    picture(file) {
        const done = spawnSync("adb", ["-s", this.serial, "exec-out", "screencap", "-p"], {
            maxBuffer: 64 * 1024 * 1024,
        });
        fs.writeFileSync(file, done.stdout);
    }

    network(on) {
        this.shell("cmd", "connectivity", "airplane-mode", on ? "disable" : "enable");
    }

    // Ends the process as the system does when it needs memory. The app must not be on the
    // screen.
    endProcess() {
        this.leavePage();
        this.shell("am", "kill", Phone.PACKAGE);
    }

    // The process id, or null when Folium does not run.
    pid() {
        const found = this.tryAdb("shell", "pidof", Phone.PACKAGE).stdout.trim();
        return found || null;
    }

    // The page of the app that runs now. A new process has a new page.
    async page() {
        const pid = this.pid();
        if (!pid) throw new Error("Folium does not run");
        if (this.current?.pid === pid && this.current.page.open) return this.current.page;
        this.leavePage();
        const socket = `localabstract:webview_devtools_remote_${pid}`;
        this.adb("forward", `tcp:${Phone.PORT}`, socket);
        const page = await PhonePage.attach(Phone.PORT);
        this.current = { pid, page };
        return page;
    }

    leavePage() {
        this.current?.page.close();
        this.current = null;
    }

    clearLog() {
        this.adb("logcat", "-c");
    }

    // What the app wrote to the system log, also from a process that ended.
    log() {
        return this.adb("logcat", "-d", "-v", "threadtime", `--uid=${this.uid()}`);
    }

    uid() {
        const listed = this.shell("pm", "list", "packages", "-U", Phone.PACKAGE);
        const found = listed.match(/^package:com\.alaydriem\.folium uid:(\d+)/m);
        if (!found) throw new Error("Folium is not installed");
        return found[1];
    }
}
