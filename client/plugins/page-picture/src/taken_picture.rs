use serde::Deserialize;

#[derive(Deserialize)]
pub(crate) struct TakenPicture {
    pub picture: String,
}
