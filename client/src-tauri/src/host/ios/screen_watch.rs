use std::ptr::NonNull;

use block2::RcBlock;
use objc2_foundation::{NSNotification, NSNotificationCenter};
use objc2_ui_kit::UIApplicationDidEnterBackgroundNotification;

// Tells when Folium left the screen. The window hears of less: it also becomes inactive under
// Control Center or a question of iOS, and it does not hear when those go away.
pub(crate) struct ScreenWatch;

impl ScreenWatch {
    // For the life of the process. iOS calls it on the main thread, and gives the app no time
    // after it returns.
    pub(crate) fn on_leave(left: impl Fn() + Send + Sync + 'static) {
        let block: RcBlock<dyn Fn(NonNull<NSNotification>)> =
            RcBlock::new(move |_: NonNull<NSNotification>| left());
        // SAFETY: the block can go to any thread, and it takes what iOS gives here. The center
        // keeps the block and its observer.
        unsafe {
            NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
                Some(UIApplicationDidEnterBackgroundNotification),
                None,
                None,
                &block,
            );
        }
    }
}
