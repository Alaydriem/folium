use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use common::request::AddFileRequest;

use super::fixture::Fixture;

// A file that comes from outside the repo.
pub struct Outside;

impl Outside {
    pub fn file(folder: Option<&str>, within: &[&str], name: &str, bytes: &[u8]) -> AddFileRequest {
        AddFileRequest {
            folder: folder.map(Fixture::path),
            within: within.iter().map(|part| part.to_string()).collect(),
            name: name.to_string(),
            data_base64: STANDARD.encode(bytes),
        }
    }
}
