// What the view of a picture tells.
pub(super) enum PreviewAppleEvent {
    Loaded,
    Failed,
    // The process of the page ended.
    Lost,
}
