use std::net::SocketAddr;
use std::sync::Arc;

use folium_server::App;
use parking_lot::Mutex;
use tempfile::TempDir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

// The real sync server, with a tap that keeps every byte that came to it.
pub struct Tap {
    _dir: TempDir,
    pub app: App,
    pub address: String,
    pub got: Arc<Mutex<Vec<u8>>>,
}

impl Tap {
    pub async fn open() -> Self {
        let dir = tempfile::tempdir().expect("temp dir");
        let app = App::open(dir.path(), false).expect("server");
        let server = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let behind = server.local_addr().expect("address");
        let served = app.clone();
        tokio::spawn(async move { served.serve(server).await });
        let front = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let address = format!("http://{}", front.local_addr().expect("address"));
        let got = Arc::new(Mutex::new(Vec::new()));
        let kept = got.clone();
        tokio::spawn(async move {
            while let Ok((caller, _)) = front.accept().await {
                tokio::spawn(Self::pass(caller, behind, kept.clone()));
            }
        });
        Self {
            _dir: dir,
            app,
            address,
            got,
        }
    }

    async fn pass(caller: TcpStream, behind: SocketAddr, kept: Arc<Mutex<Vec<u8>>>) {
        let Ok(server) = TcpStream::connect(behind).await else {
            return;
        };
        let (mut from_caller, mut to_caller) = caller.into_split();
        let (mut from_server, mut to_server) = server.into_split();
        let up = async move {
            let mut buffer = [0u8; 4096];
            while let Ok(count @ 1..) = from_caller.read(&mut buffer).await {
                kept.lock().extend_from_slice(&buffer[..count]);
                if to_server.write_all(&buffer[..count]).await.is_err() {
                    break;
                }
            }
        };
        // A side that ends, ends both, as with no tap.
        tokio::select! {
            () = up => {}
            _ = tokio::io::copy(&mut from_server, &mut to_caller) => {}
        }
    }
}
