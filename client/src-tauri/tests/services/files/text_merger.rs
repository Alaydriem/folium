use folium_lib::services::files::{TextMerge, TextMerger};

#[test]
fn changes_in_different_lines_merge() {
    let merged = TextMerger::merge("a\nb\nc\nd\n", "A\nb\nc\nd\n", "a\nb\nc\nD\n");
    assert_eq!(merged, TextMerge::Clean("A\nb\nc\nD\n".to_string()));
}

#[test]
fn changes_in_the_same_line_are_a_conflict() {
    let merged = TextMerger::merge("a\nb\n", "a\nmine\n", "a\ntheirs\n");
    assert_eq!(merged, TextMerge::Conflict);
}

#[test]
fn a_change_on_one_side_wins() {
    let base = "a\r\nb";
    let changed = "a\r\nB";
    let clean = TextMerge::Clean(changed.to_string());
    assert_eq!(TextMerger::merge(base, changed, base), clean);
    assert_eq!(TextMerger::merge(base, base, changed), clean);
    assert_eq!(TextMerger::merge(base, changed, changed), clean);
}

#[test]
fn a_clean_merge_of_separate_lines_loses_no_change() {
    let base: Vec<String> = (0..30).map(|line| format!("line {}\n", line % 7)).collect();
    let (mut clean, mut merges) = (0, 0);
    for first in 0..28 {
        for second in first + 2..30 {
            let mut mine = base.clone();
            let mut other = base.clone();
            let mut both = base.clone();
            mine[first] = "mine\n".to_string();
            other[second] = "other\n".to_string();
            both[first] = "mine\n".to_string();
            both[second] = "other\n".to_string();
            let merged = TextMerger::merge(&base.concat(), &mine.concat(), &other.concat());
            merges += 1;
            // A conflict keeps both texts, but most of these lines are far apart.
            if let TextMerge::Clean(text) = merged {
                clean += 1;
                assert_eq!(text, both.concat(), "{first} {second}");
            }
        }
    }
    assert!(clean * 10 >= merges * 9, "{clean} of {merges} were clean");
}
