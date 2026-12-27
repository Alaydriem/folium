use std::ptr::NonNull;
use std::sync::OnceLock;

use apple_native_keyring_store::protected::Store;
use block2::RcBlock;
use objc2::AnyThread;
use objc2::rc::Retained;
use objc2_background_tasks::{BGProcessingTaskRequest, BGTask, BGTaskScheduler};
use objc2_foundation::NSString;
use tauri_plugin_curia::curia;

use super::RunningTask;
use crate::core_setup::CoreSetup;
use crate::host::IosTaskId;
use crate::services::sync::RunAnswer;

static REGISTERED: OnceLock<bool> = OnceLock::new();

// The sync that iOS runs at a time of its choice, also when it must start Folium for it.
pub(crate) struct RetryTask;

impl RetryTask {
    // Before the app starts: iOS stops an app that registers later than its launch.
    pub(crate) fn register() {
        // A run with no window reads the tokens before the keyring plugin exists.
        if let Ok(store) = Store::new() {
            keyring_core::set_default_store(store);
        }
        let handler: RcBlock<dyn Fn(NonNull<BGTask>)> = RcBlock::new(|task: NonNull<BGTask>| {
            // SAFETY: iOS keeps the task alive during this call.
            if let Some(task) = unsafe { Retained::retain(task.as_ptr()) } {
                Self::start(task);
            }
        });
        // SAFETY: the handler has the type that iOS calls, and this name is registered one time.
        let registered = unsafe {
            BGTaskScheduler::sharedScheduler()
                .registerForTaskWithIdentifier_usingQueue_launchHandler(
                    &NSString::from_str(IosTaskId::RETRY),
                    None,
                    &handler,
                )
        };
        let _ = REGISTERED.set(registered);
    }

    // The log starts after the registration, so it is told then.
    pub(crate) fn report() {
        if REGISTERED.get() == Some(&true) {
            curia::info!("the retry task is registered");
        } else {
            curia::error!("the retry task is not registered");
        }
    }

    // A second request takes the place of the first.
    pub(crate) fn submit() {
        // SAFETY: plain calls on an object that only this function has.
        let submitted = unsafe {
            let request = BGProcessingTaskRequest::initWithIdentifier(
                BGProcessingTaskRequest::alloc(),
                &NSString::from_str(IosTaskId::RETRY),
            );
            request.setRequiresNetworkConnectivity(true);
            request.setRequiresExternalPower(false);
            BGTaskScheduler::sharedScheduler().submitTaskRequest_error(&request)
        };
        if let Err(e) = submitted {
            curia::warn!("iOS did not take the retry", {
                "error": e.localizedDescription().to_string(),
            });
        }
    }

    fn start(task: Retained<BGTask>) {
        let running = RunningTask::new_shared(task);
        tauri::async_runtime::spawn(async move {
            let core = CoreSetup::of_bundle().and_then(|setup| setup.core());
            let again = match core {
                Ok(core) => {
                    let answer = core.sync.run_waiting(running.stop()).await;
                    curia::info!("a retry of the system ended", {
                        "again": answer == RunAnswer::Again,
                    });
                    answer == RunAnswer::Again
                }
                Err(e) => {
                    curia::error!("a retry could not start", { "error": e.to_string() });
                    true
                }
            };
            running.finish(again);
        });
    }
}
