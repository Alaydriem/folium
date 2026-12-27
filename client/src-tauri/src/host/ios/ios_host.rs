use common::structs::Notice;
use common::structs::sync::backend::StopFlag;
use common::traits::SyncHost;
use objc2::MainThreadMarker;
use objc2_foundation::{NSBundle, NSString};
use objc2_ui_kit::{UIApplication, UIApplicationState};

use super::{BackgroundTime, NoticeCenter, RetryTask};

#[derive(Default)]
pub struct IosHost {
    time: BackgroundTime,
}

impl IosHost {
    pub fn new() -> Self {
        Self {
            time: BackgroundTime::new(),
        }
    }

    // iOS started Folium for a retry, and nobody sees it. With a scene manifest the app is set up
    // only when a screen comes, and its state then still says "background".
    pub(crate) fn started_unseen() -> bool {
        let scenes = NSBundle::mainBundle()
            .objectForInfoDictionaryKey(&NSString::from_str("UIApplicationSceneManifest"))
            .is_some();
        !scenes
            && MainThreadMarker::new().is_some_and(|main| {
                UIApplication::sharedApplication(main).applicationState()
                    == UIApplicationState::Background
            })
    }
}

impl SyncHost for IosHost {
    fn queue_retry(&self) {
        RetryTask::submit();
    }

    fn begin_time(&self, stop: StopFlag) {
        self.time.begin(stop);
    }

    fn end_time(&self) {
        self.time.end();
    }

    fn show(&self, notice: &Notice) {
        NoticeCenter::show(notice);
    }

    fn plan(&self, notice: &Notice, at_ms: u64) {
        NoticeCenter::plan(notice, at_ms);
    }

    fn unplan(&self, repo_id: &str) {
        NoticeCenter::unplan(repo_id);
    }

    fn clear(&self, repo_id: &str) {
        NoticeCenter::clear(repo_id);
    }

    fn ask(&self) {
        NoticeCenter::ask();
    }
}
