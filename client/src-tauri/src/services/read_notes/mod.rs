// The service has the name of its folder, as each service file has the name of its type.
#[allow(clippy::module_inception)]
pub mod read_notes;
mod read_row;
mod read_store;

pub use read_notes::ReadNotes;
