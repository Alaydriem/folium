import net from "node:net";

export class Ports {
    // The wanted port, or a free one when something listens there.
    static async take(wanted = 0) {
        return (await Ports.open(wanted)) ?? (await Ports.open(0));
    }

    static open(port) {
        return new Promise((done) => {
            const server = net.createServer();
            server.once("error", () => done(null));
            server.listen(port, "127.0.0.1", () => {
                const found = server.address().port;
                server.close(() => done(found));
            });
        });
    }
}
