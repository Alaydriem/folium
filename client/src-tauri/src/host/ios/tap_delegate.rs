use block2::DynBlock;
use objc2::rc::Retained;
use objc2::runtime::{NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{AnyThread, define_class, msg_send};
use objc2_user_notifications::{
    UNNotificationResponse, UNUserNotificationCenter, UNUserNotificationCenterDelegate,
};

use super::NoticeCenter;
use crate::host::OpenRequest;

define_class!(
    // Hears of a tap on a notice.
    // SAFETY: NSObject asks nothing of a class below it, and this one has no `Drop`.
    #[unsafe(super(NSObject))]
    #[name = "FoliumTapDelegate"]
    pub(crate) struct TapDelegate;

    unsafe impl NSObjectProtocol for TapDelegate {}

    #[allow(non_snake_case)]
    unsafe impl UNUserNotificationCenterDelegate for TapDelegate {
        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn userNotificationCenter_didReceiveNotificationResponse_withCompletionHandler(
            &self,
            _center: &UNUserNotificationCenter,
            response: &UNNotificationResponse,
            completion_handler: &DynBlock<dyn Fn()>,
        ) {
            let name = response.notification().request().identifier().to_string();
            if let Some(repo_id) = NoticeCenter::repo_of(&name) {
                OpenRequest::put(repo_id.to_string());
            }
            completion_handler.call(());
        }
    }
);

impl TapDelegate {
    // Before the app starts, or iOS drops the tap that started it.
    pub(crate) fn install() {
        // SAFETY: `init` of NSObject has this type.
        let delegate: Retained<Self> = unsafe { msg_send![Self::alloc(), init] };
        UNUserNotificationCenter::currentNotificationCenter()
            .setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        // The center does not keep it alive, and it is needed until the process ends.
        std::mem::forget(delegate);
    }
}
