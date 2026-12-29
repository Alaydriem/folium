// The search text of one notebook. Only this module knows how it is kept.
pub mod fts5_backend;
pub mod plain_backend;
pub mod search_backend;
pub mod search_backend_type;
pub mod search_text;
mod text_query;
mod text_state;

pub use fts5_backend::Fts5Backend;
pub use plain_backend::PlainBackend;
pub use search_backend::SearchBackend;
pub use search_backend_type::SearchBackendType;
pub use search_text::SearchText;
use text_query::TextQuery;
use text_state::TextState;
