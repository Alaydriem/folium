pub mod errors;
pub mod request;
pub mod response;
pub mod structs;
pub mod traits;

// The one path every Folium crate reaches the logger by.
pub use curia;
pub use serde::{Deserialize, Serialize};
