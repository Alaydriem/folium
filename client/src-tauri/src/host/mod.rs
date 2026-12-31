// The system that the app runs on, as sync sees it.
#[cfg(target_os = "android")]
pub(crate) mod android;
pub mod file_door;
pub mod file_request;
pub mod host_type;
#[cfg(target_os = "ios")]
pub(crate) mod ios;
pub mod ios_task_id;
pub mod job_runs;
pub mod link_door;
pub mod link_request;
#[cfg(windows)]
pub mod markdown_files;
pub mod memory_host;
pub mod open_request;

pub use file_door::FileDoor;
pub use file_request::FileRequest;
pub use host_type::SyncHostType;
pub use ios_task_id::IosTaskId;
pub use job_runs::JobRuns;
pub use link_door::LinkDoor;
pub use link_request::LinkRequest;
#[cfg(windows)]
pub use markdown_files::MarkdownFiles;
pub use memory_host::MemoryHost;
pub use open_request::OpenRequest;
