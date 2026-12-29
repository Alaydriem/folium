use tokio::sync::watch;

// Counts one picture that a list waits for, for as long as this lives.
pub(crate) struct Asking<'a> {
    asks: &'a watch::Sender<usize>,
}

impl<'a> Asking<'a> {
    pub(crate) fn new(asks: &'a watch::Sender<usize>) -> Self {
        asks.send_modify(|count| *count += 1);
        Self { asks }
    }
}

impl Drop for Asking<'_> {
    fn drop(&mut self) {
        self.asks.send_modify(|count| *count -= 1);
    }
}
