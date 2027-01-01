// One request as the report server read it.
#[derive(Debug, Clone)]
pub struct ServerRequest {
    // The request line, then one line for each header.
    pub head: Vec<String>,
    pub body: String,
}

impl ServerRequest {
    pub fn line(&self) -> &str {
        self.head.first().map_or("", String::as_str)
    }

    pub fn header(&self, name: &str) -> Option<&str> {
        self.head
            .iter()
            .filter_map(|line| line.split_once(": "))
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value)
    }
}
