use sentry::protocol::Frame;

// Cuts the frames of the panic hook at work from the end of a stack.
pub struct HookFrames;

impl HookFrames {
    // The function that every panic goes through. Toolchains name it differently.
    const PANIC_ENTRY: [&'static str; 3] = [
        "std::panicking::panic_handler",
        "begin_panic_handler",
        "rust_begin_unwind",
    ];

    // Takes two stacks that one function took at two of its lines, the oldest frame first. That
    // function was called by the hook. A release build has no names, so the place where the two
    // differ is what tells the function apart.
    pub fn cut(first: Vec<Frame>, second: Vec<Frame>) -> Vec<Frame> {
        let same = first
            .iter()
            .zip(&second)
            .take_while(|(one, other)| one.instruction_addr == other.instruction_addr)
            .count();
        let mut frames = first;
        if same > 0 && same < frames.len() {
            frames.truncate(same);
            // The newest that is left is the hook. One address can stand for several names.
            let hook = frames.last().and_then(|frame| frame.instruction_addr);
            while frames
                .last()
                .is_some_and(|frame| frame.instruction_addr == hook)
            {
                frames.pop();
            }
        }
        // With names, the machinery of the panic goes too.
        if let Some(entry) = frames.iter().position(|frame| {
            frame
                .function
                .as_deref()
                .is_some_and(|name| Self::PANIC_ENTRY.iter().any(|entry| name.contains(entry)))
        }) {
            frames.truncate(entry);
        }
        frames
    }
}
