use serde::Serialize;

#[derive(Serialize)]
pub struct JoinResponse {
    pub key: String,
}
