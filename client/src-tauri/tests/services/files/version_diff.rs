use common::structs::{TextChange, VersionPart};
use folium_lib::services::files::VersionDiff;

struct Marks;

impl Marks {
    fn of(before: &str, after: &str) -> Vec<(TextChange, String)> {
        Self::rows(VersionDiff::parts(before, after))
    }

    fn rows(parts: Vec<VersionPart>) -> Vec<(TextChange, String)> {
        parts.into_iter().map(|p| (p.change, p.text)).collect()
    }

    fn same(text: &str) -> (TextChange, String) {
        (TextChange::Same, text.to_string())
    }

    fn added(text: &str) -> (TextChange, String) {
        (TextChange::Added, text.to_string())
    }

    fn removed(text: &str) -> (TextChange, String) {
        (TextChange::Removed, text.to_string())
    }
}

#[test]
fn marks_changed_words() {
    assert_eq!(
        Marks::of(
            "The wall holds the heat all evening.\n",
            "The wall holds the heat until midnight.\n"
        ),
        [
            Marks::same("The wall holds the heat "),
            Marks::removed("all evening"),
            Marks::added("until midnight"),
            Marks::same(".\n"),
        ]
    );
}

#[test]
fn marks_a_whole_new_line() {
    assert_eq!(
        Marks::of("mint\nrue\n", "mint\nsage by the wall\nrue\n"),
        [
            Marks::same("mint\n"),
            Marks::added("sage by the wall\n"),
            Marks::same("rue\n"),
        ]
    );
}

#[test]
fn marks_a_removed_line() {
    assert_eq!(
        Marks::of("mint\nsage by the wall\nrue\n", "mint\nrue\n"),
        [
            Marks::same("mint\n"),
            Marks::removed("sage by the wall\n"),
            Marks::same("rue\n"),
        ]
    );
}

#[test]
fn joins_neighbours_of_one_kind() {
    assert_eq!(
        Marks::of(
            "beds\nred clay pots\nold green hose\nshed\n",
            "beds\nblue tin cans\nnew long rope\nshed\n"
        ),
        [
            Marks::same("beds\n"),
            Marks::removed("red clay pots"),
            Marks::added("blue tin cans"),
            Marks::same("\n"),
            Marks::removed("old green hose"),
            Marks::added("new long rope"),
            Marks::same("\nshed\n"),
        ]
    );
}

#[test]
fn marks_only_the_marks_of_bold() {
    assert_eq!(
        Marks::of("water the mint\n", "water the **mint**\n"),
        [
            Marks::same("water the "),
            Marks::added("**"),
            Marks::same("mint"),
            Marks::added("**"),
            Marks::same("\n"),
        ]
    );
}

#[test]
fn marks_a_line_end_at_the_end_of_the_note() {
    assert_eq!(
        Marks::of("mint", "mint\n"),
        [Marks::same("mint"), Marks::added("\n")]
    );
}

#[test]
fn marks_a_large_place_by_whole_lines() {
    let lines = |word: &str| -> String { (0..201).map(|n| format!("{word} {n}\n")).collect() };
    let (before, after) = (lines("row"), lines("bed"));

    assert_eq!(
        Marks::of(&before, &after),
        [Marks::removed(&before), Marks::added(&after)]
    );
}

#[test]
fn ignores_a_change_of_line_ends() {
    assert_eq!(
        Marks::of("mint\r\nrue\r\n", "mint\nrue\n"),
        [Marks::same("mint\nrue\n")]
    );
}

#[test]
fn same_and_added_parts_are_the_new_text() {
    let before = "# Beds\n\nThe north bed has mint and sage.\nWater at noon.\n\n- rake\n- hoe";
    let after = "# Beds\nThe south bed has sage, rue and a **fig**.\n\n- hoe\n- twine\n";

    let parts = VersionDiff::parts(before, after);

    let joined = |left_out: TextChange| -> String {
        parts
            .iter()
            .filter(|p| p.change != left_out)
            .map(|p| p.text.as_str())
            .collect()
    };
    assert_eq!(joined(TextChange::Removed), after);
    assert_eq!(joined(TextChange::Added), before);
}
