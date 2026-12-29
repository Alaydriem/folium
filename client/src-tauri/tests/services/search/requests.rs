use common::request::SearchRequest;
use common::structs::{SearchField, SearchKind};

use crate::services::files::fixture::Fixture;

// The requests of the search tests: every file of the one notebook, in all fields.
pub struct Requests;

impl Requests {
    pub fn of(query: &str) -> SearchRequest {
        SearchRequest {
            query: query.to_string(),
            repo_ids: vec![Fixture::REPO.to_string()],
            folder: None,
            kinds: SearchKind::files(),
            fields: SearchField::all(),
            from_path: None,
            limit: 0,
            moving: Vec::new(),
        }
    }
}
