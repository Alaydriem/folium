import dgram from "node:dgram";
import net from "node:net";

// A TCP listener and a UDP socket with the same number on this computer.
export class PortPair {
    static TRIES = 5;

    // Windows can refuse for UDP a number that is free for TCP, so another pair is taken then.
    // `serve` answers each TCP connection.
    static async open(serve, { socket = () => dgram.createSocket("udp4") } = {}) {
        let reason = "";
        for (let at = 0; at < PortPair.TRIES; at++) {
            const listener = net.createServer(serve);
            const datagrams = socket();
            try {
                await PortPair.ready(listener, (done) => listener.listen(0, "127.0.0.1", done));
                const { port } = listener.address();
                await PortPair.ready(datagrams, (done) => datagrams.bind(port, "127.0.0.1", done));
                return { listener, datagrams };
            } catch (error) {
                reason = error.message;
                listener.close();
                datagrams.close();
            }
        }
        throw new Error(`no port for both TCP and UDP in ${PortPair.TRIES} tries: ${reason}`);
    }

    // A failed bind calls no callback. It only emits "error".
    static ready(emitter, start) {
        return new Promise((done, failed) => {
            emitter.once("error", failed);
            start(() => {
                emitter.off("error", failed);
                done();
            });
        });
    }
}
