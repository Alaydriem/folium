use folium_lib::services::remote_images::{HttpsTransport, ImageTransport, RemoteImageService};
use reqwest::Url;
use tokio::io::AsyncReadExt;
use tokio::net::TcpListener;

// `.invalid` never resolves, so the connection can only come from the address that was given.
#[tokio::test]
async fn connects_to_the_address_it_is_given_and_looks_nothing_up() {
    // Installs the TLS provider.
    let _ = RemoteImageService::new();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let url = Url::parse(&format!("https://picture.invalid:{}/a.png", address.port())).unwrap();
    let server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut first = [0u8; 1];
        socket.read_exact(&mut first).await.unwrap();
        first[0]
    });

    let answer = HttpsTransport.get(&url, &[address]).await;

    // A TLS handshake starts with this byte.
    let first = tokio::time::timeout(std::time::Duration::from_secs(5), server).await;
    assert_eq!(first.unwrap().unwrap(), 0x16);
    assert!(answer.is_err());
}

// A redirect that the client followed by itself would skip the address check.
#[test]
fn the_client_follows_no_redirect_by_itself() {
    let _ = RemoteImageService::new();
    let client = HttpsTransport::client("picture.invalid", &[]).unwrap();

    let shown = format!("{client:?}");

    assert!(shown.contains("Policy(None)"), "{shown}");
}

#[tokio::test]
async fn uses_no_proxy_of_the_system() {
    let _ = RemoteImageService::new();
    let proxy = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = server.local_addr().unwrap();
    // SAFETY: nextest runs each test in a process of its own, and nothing reads the environment
    // at this time.
    unsafe {
        std::env::set_var(
            "HTTPS_PROXY",
            format!("http://{}", proxy.local_addr().unwrap()),
        );
    }
    let url = Url::parse(&format!("https://picture.invalid:{}/a.png", address.port())).unwrap();
    let asked = tokio::spawn(async move { HttpsTransport.get(&url, &[address]).await.is_err() });

    let reached = tokio::time::timeout(std::time::Duration::from_secs(5), server.accept()).await;
    asked.abort();

    assert!(reached.is_ok(), "the connection did not go to the server");
}
