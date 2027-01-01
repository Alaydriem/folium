use folium_lib::services::reports::HookFrames;
use sentry::protocol::Frame;

// Stacks as a build without debug names gives them: addresses only.
struct Stack;

impl Stack {
    fn of(addresses: &[u64]) -> Vec<Frame> {
        addresses
            .iter()
            .map(|address| Frame {
                instruction_addr: Some((*address).into()),
                ..Default::default()
            })
            .collect()
    }

    fn addresses(frames: &[Frame]) -> Vec<u64> {
        frames
            .iter()
            .filter_map(|frame| frame.instruction_addr.map(|address| address.0))
            .collect()
    }
}

// Two stacks of one fault differ first in the function that took them, which the hook called.
#[test]
fn without_names_the_frames_of_the_hook_are_cut() {
    let first = Stack::of(&[1, 2, 3, 9, 10, 50, 51]);
    let second = Stack::of(&[1, 2, 3, 9, 11, 50, 51]);

    let kept = HookFrames::cut(first, second);

    assert_eq!(Stack::addresses(&kept), [1, 2, 3]);
}

#[test]
fn with_names_the_frames_end_where_the_panic_began() {
    let mut first = Stack::of(&[1, 2, 3, 4, 9, 10, 50]);
    first[2].function = Some("std::panicking::panic_handler".to_string());
    let second = Stack::of(&[1, 2, 3, 4, 9, 11, 50]);

    let kept = HookFrames::cut(first, second);

    assert_eq!(Stack::addresses(&kept), [1, 2]);
}
