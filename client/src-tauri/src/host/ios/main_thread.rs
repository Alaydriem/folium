use dispatch2::DispatchQueue;
use objc2::MainThreadMarker;

pub(crate) struct MainThread;

impl MainThread {
    // At once on the main thread, else later on it. Never waits.
    pub(crate) fn run(work: impl FnOnce(MainThreadMarker) + Send + 'static) {
        if let Some(main) = MainThreadMarker::new() {
            work(main);
            return;
        }
        DispatchQueue::main().exec_async(move || {
            if let Some(main) = MainThreadMarker::new() {
                work(main);
            }
        });
    }
}
