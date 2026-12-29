use serde::Serialize;

#[derive(Serialize)]
pub struct CodeResponse {
    pub code: String,
}
