use std::time::{Duration, SystemTime, UNIX_EPOCH};

use block2::RcBlock;
use common::structs::Notice;
use objc2::rc::Retained;
use objc2::runtime::Bool;
use objc2_foundation::{NSArray, NSError, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest,
    UNNotificationSound, UNNotificationTrigger, UNTimeIntervalNotificationTrigger,
    UNUserNotificationCenter,
};
use tauri_plugin_curia::curia;

// The notices of Folium on iOS. A repo has one name there, so a new notice replaces the old one.
pub(crate) struct NoticeCenter;

impl NoticeCenter {
    const PREFIX: &str = "folium-";
    // iOS takes no shorter time.
    const SHORTEST: Duration = Duration::from_secs(1);

    pub(crate) fn repo_of(name: &str) -> Option<&str> {
        name.strip_prefix(Self::PREFIX)
    }

    pub(crate) fn show(notice: &Notice) {
        Self::add(notice, None);
    }

    pub(crate) fn plan(notice: &Notice, at_ms: u64) {
        let wait = (UNIX_EPOCH + Duration::from_millis(at_ms))
            .duration_since(SystemTime::now())
            .unwrap_or_default()
            .max(Self::SHORTEST);
        let trigger = UNTimeIntervalNotificationTrigger::triggerWithTimeInterval_repeats(
            wait.as_secs_f64(),
            false,
        );
        Self::add(notice, Some(&trigger));
    }

    pub(crate) fn unplan(repo_id: &str) {
        UNUserNotificationCenter::currentNotificationCenter()
            .removePendingNotificationRequestsWithIdentifiers(&Self::names(repo_id));
    }

    pub(crate) fn clear(repo_id: &str) {
        Self::unplan(repo_id);
        UNUserNotificationCenter::currentNotificationCenter()
            .removeDeliveredNotificationsWithIdentifiers(&Self::names(repo_id));
    }

    pub(crate) fn ask() {
        let answered: RcBlock<dyn Fn(Bool, *mut NSError)> =
            RcBlock::new(|allowed: Bool, error: *mut NSError| {
                Self::report("ask", error);
                curia::info!("the person answered about notices", {
                    "allowed": allowed.as_bool(),
                });
            });
        UNUserNotificationCenter::currentNotificationCenter()
            .requestAuthorizationWithOptions_completionHandler(
                UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
                &answered,
            );
    }

    fn add(notice: &Notice, trigger: Option<&UNNotificationTrigger>) {
        let content = UNMutableNotificationContent::new();
        content.setBody(&NSString::from_str(&notice.text));
        content.setSound(Some(&UNNotificationSound::defaultSound()));
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &Self::name(&notice.repo_id),
            &content,
            trigger,
        );
        let added: RcBlock<dyn Fn(*mut NSError)> = RcBlock::new(|error: *mut NSError| {
            Self::report("add", error);
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .addNotificationRequest_withCompletionHandler(&request, Some(&added));
    }

    fn report(step: &str, error: *mut NSError) {
        // SAFETY: iOS gives nothing, or an error that lives during the call.
        if let Some(error) = unsafe { error.as_ref() } {
            curia::warn!("iOS refused a step with notices", {
                "step": step.to_string(),
                "error": error.localizedDescription().to_string(),
            });
        }
    }

    fn name(repo_id: &str) -> Retained<NSString> {
        NSString::from_str(&format!("{}{repo_id}", Self::PREFIX))
    }

    fn names(repo_id: &str) -> Retained<NSArray<NSString>> {
        NSArray::from_retained_slice(&[Self::name(repo_id)])
    }
}
