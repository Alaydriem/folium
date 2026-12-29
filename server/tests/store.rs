use std::time::SystemTime;

use crate::bench::Bench;

#[tokio::test(start_paused = true)]
async fn the_store_holds_hashes_and_never_a_key_or_a_code() {
    let bench = Bench::new();
    let key = bench.person().await;
    let device_code = bench
        .app
        .invites()
        .device_code(Bench::first_device(), SystemTime::now())
        .unwrap();
    let invite = bench.invite();
    let secrets = [
        key,
        device_code.to_string(),
        device_code.to_string().replace('-', ""),
        invite.replace('-', ""),
        invite,
    ];

    for entry in std::fs::read_dir(bench.dir.path()).unwrap() {
        let bytes = std::fs::read(entry.unwrap().path()).unwrap();
        let held = String::from_utf8_lossy(&bytes);
        for secret in &secrets {
            assert!(!held.contains(secret.as_str()));
        }
    }
}

#[tokio::test(start_paused = true)]
async fn a_restart_keeps_people_and_forgets_channels() {
    let bench = Bench::new();
    let key = bench.person().await;
    let channel = Bench::channel(1);
    let stream = bench.listen(&key, std::slice::from_ref(&channel)).await;
    drop(stream);

    let bench = bench.restart();
    assert_eq!(bench.app.accounts().people().unwrap().len(), 1);
    let status = bench.ring(&key, &channel).await;
    assert_eq!(status, axum::http::StatusCode::FORBIDDEN);
    let others: Vec<String> = (100..200).map(Bench::channel).collect();
    let _stream = bench.listen(&key, &others).await;
}
