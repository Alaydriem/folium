// The system that the app runs on, as sync sees it.
#[cfg(target_os = "android")]
pub(crate) mod android;
pub mod host_type;
#[cfg(target_os = "ios")]
pub(crate) mod ios;
pub mod ios_task_id;
pub mod job_runs;
pub mod link_door;
pub mod link_request;
pub mod memory_host;
pub mod open_request;

pub use host_type::SyncHostType;
pub use ios_task_id::IosTaskId;
pub use job_runs::JobRuns;
pub use link_door::LinkDoor;
pub use link_request::LinkRequest;
pub use memory_host::MemoryHost;
pub use open_request::OpenRequest;
