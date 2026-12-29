use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TakeRequest {
    pub url: String,
    pub frame_script: String,
}
