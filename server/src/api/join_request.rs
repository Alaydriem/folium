use serde::Deserialize;

#[derive(Deserialize)]
pub struct JoinRequest {
    pub code: String,
}
