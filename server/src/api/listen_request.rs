use serde::Deserialize;

#[derive(Deserialize)]
pub struct ListenRequest {
    pub channels: Vec<String>,
}
