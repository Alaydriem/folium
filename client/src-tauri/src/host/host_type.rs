use common::structs::Notice;
use common::structs::sync::backend::StopFlag;
use common::traits::SyncHost;

#[cfg(target_os = "android")]
use super::android::AndroidHost;
#[cfg(target_os = "ios")]
use super::ios::IosHost;
use super::memory_host::MemoryHost;

pub enum SyncHostType {
    // A computer: the app itself goes on in the background.
    None,
    Memory(MemoryHost),
    #[cfg(target_os = "android")]
    Android(AndroidHost),
    #[cfg(target_os = "ios")]
    Ios(IosHost),
}

impl SyncHostType {
    // On a phone no other program reaches the folder of the app.
    pub fn is_phone(&self) -> bool {
        !matches!(self, Self::None)
    }
}

impl SyncHost for SyncHostType {
    fn queue_retry(&self) {
        match self {
            Self::None => {}
            Self::Memory(host) => host.queue_retry(),
            #[cfg(target_os = "android")]
            Self::Android(host) => host.queue_retry(),
            #[cfg(target_os = "ios")]
            Self::Ios(host) => host.queue_retry(),
        }
    }

    fn begin_time(&self, stop: StopFlag) {
        match self {
            Self::None => {}
            Self::Memory(host) => host.begin_time(stop),
            #[cfg(target_os = "android")]
            Self::Android(host) => host.begin_time(stop),
            #[cfg(target_os = "ios")]
            Self::Ios(host) => host.begin_time(stop),
        }
    }

    fn end_time(&self) {
        match self {
            Self::None => {}
            Self::Memory(host) => host.end_time(),
            #[cfg(target_os = "android")]
            Self::Android(host) => host.end_time(),
            #[cfg(target_os = "ios")]
            Self::Ios(host) => host.end_time(),
        }
    }

    fn show(&self, notice: &Notice) {
        match self {
            Self::None => {}
            Self::Memory(host) => host.show(notice),
            #[cfg(target_os = "android")]
            Self::Android(host) => host.show(notice),
            #[cfg(target_os = "ios")]
            Self::Ios(host) => host.show(notice),
        }
    }

    fn plan(&self, notice: &Notice, at_ms: u64) {
        match self {
            Self::None => {}
            Self::Memory(host) => host.plan(notice, at_ms),
            #[cfg(target_os = "android")]
            Self::Android(host) => host.plan(notice, at_ms),
            #[cfg(target_os = "ios")]
            Self::Ios(host) => host.plan(notice, at_ms),
        }
    }

    fn unplan(&self, repo_id: &str) {
        match self {
            Self::None => {}
            Self::Memory(host) => host.unplan(repo_id),
            #[cfg(target_os = "android")]
            Self::Android(host) => host.unplan(repo_id),
            #[cfg(target_os = "ios")]
            Self::Ios(host) => host.unplan(repo_id),
        }
    }

    fn clear(&self, repo_id: &str) {
        match self {
            Self::None => {}
            Self::Memory(host) => host.clear(repo_id),
            #[cfg(target_os = "android")]
            Self::Android(host) => host.clear(repo_id),
            #[cfg(target_os = "ios")]
            Self::Ios(host) => host.clear(repo_id),
        }
    }

    fn ask(&self) {
        match self {
            Self::None => {}
            Self::Memory(host) => host.ask(),
            #[cfg(target_os = "android")]
            Self::Android(host) => host.ask(),
            #[cfg(target_os = "ios")]
            Self::Ios(host) => host.ask(),
        }
    }
}
