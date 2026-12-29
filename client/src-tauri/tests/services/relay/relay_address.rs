use folium_lib::services::relay::RelayAddress;

#[test]
fn https_and_a_home_network_over_http_are_taken() {
    for (typed, used) in [
        (" https://sync.example.org ", "https://sync.example.org"),
        ("https://sync.example.org/", "https://sync.example.org"),
        (
            "https://sync.example.org:8443",
            "https://sync.example.org:8443",
        ),
        ("http://192.168.1.5", "http://192.168.1.5"),
        ("http://10.0.0.7:8087", "http://10.0.0.7:8087"),
        ("http://127.0.0.1:8087", "http://127.0.0.1:8087"),
        ("http://[::1]:8087", "http://[::1]:8087"),
        ("http://nas.local:8087", "http://nas.local:8087"),
    ] {
        assert_eq!(RelayAddress::check(typed).expect(typed), used);
    }
}

#[test]
fn an_address_that_would_show_the_key_or_cannot_work_is_refused_with_a_reason() {
    for (typed, words) in [
        ("http://example.org", "home network"),
        ("http://8.8.8.8", "home network"),
        ("https://example.org/folium", "nothing after it"),
        ("https://example.org?a=1", "nothing after it"),
        ("https://me:secret@example.org", "password"),
        ("ftp://example.org", "not the address"),
        ("example.org", "not the address"),
        ("", "not the address"),
    ] {
        let why = RelayAddress::check(typed).expect_err(typed).to_string();
        assert!(why.contains(words), "{typed}: {why}");
        assert!(!why.contains("secret"), "{why}");
    }
}
