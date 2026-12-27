use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;

// A server that answers every request with "401".
pub struct Refusing;

impl Refusing {
    // A server that takes each connection and then says nothing.
    pub fn silent() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        let port = listener.local_addr().expect("address").port();
        thread::spawn(move || {
            let held: Vec<_> = listener.incoming().collect();
            drop(held);
        });
        port
    }

    pub fn start() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").expect("listen");
        let port = listener.local_addr().expect("address").port();
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                thread::spawn(move || {
                    let mut stream = stream;
                    let mut request = [0u8; 4096];
                    while stream.read(&mut request).is_ok_and(|read| read > 0) {
                        let _ = stream.write_all(
                            b"HTTP/1.1 401 Unauthorized\r\n\
                              WWW-Authenticate: Basic realm=\"x\"\r\nContent-Length: 0\r\n\r\n",
                        );
                    }
                });
            }
        });
        port
    }
}
