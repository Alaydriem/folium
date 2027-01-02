use common::structs::PageFrame;
use sentry::protocol::Frame;

use super::FramePath;

// What of a fault of the page may go into a report. The page is not trusted with that decision,
// so each field is checked here.
pub(crate) struct PageReport;

impl PageReport {
    // Where the window loads the built page from: Windows and Android, then macOS and iOS. An
    // artifact has another origin.
    const ROOTS: [&'static str; 2] = ["http://tauri.localhost/", "tauri://localhost/"];
    // The folder of the scripts that the build makes.
    const SCRIPTS: &'static str = "_app/immutable/";
    // Where those scripts lie in this repository.
    pub(crate) const BUILT: &'static str = "client/build/";
    const LONGEST_NAME: usize = 128;
    // The names of the errors of JavaScript and of `DOMException`.
    const KINDS: &'static [&'static str] = &[
        "Error",
        "AggregateError",
        "EvalError",
        "InternalError",
        "RangeError",
        "ReferenceError",
        "SyntaxError",
        "TypeError",
        "URIError",
        "DOMException",
        "AbortError",
        "ConstraintError",
        "DataCloneError",
        "DataError",
        "EncodingError",
        "HierarchyRequestError",
        "InUseAttributeError",
        "IndexSizeError",
        "InvalidAccessError",
        "InvalidCharacterError",
        "InvalidModificationError",
        "InvalidNodeTypeError",
        "InvalidStateError",
        "NamespaceError",
        "NetworkError",
        "NoModificationAllowedError",
        "NotAllowedError",
        "NotFoundError",
        "NotReadableError",
        "NotSupportedError",
        "OperationError",
        "OptOutError",
        "QuotaExceededError",
        "ReadOnlyError",
        "SecurityError",
        "TimeoutError",
        "TransactionInactiveError",
        "TypeMismatchError",
        "URLMismatchError",
        "UnknownError",
        "VersionError",
        "WrongDocumentError",
    ];

    // A name that is not known can be any text.
    pub(crate) fn kind(written: &str) -> &'static str {
        Self::KINDS
            .iter()
            .find(|kind| **kind == written)
            .copied()
            .unwrap_or("Error")
    }

    // None when the line is not in a script of the app.
    pub(crate) fn frame(frame: &PageFrame) -> Option<Frame> {
        let inside = Self::ROOTS
            .iter()
            .find_map(|root| frame.file.strip_prefix(root))
            .filter(|inside| inside.starts_with(Self::SCRIPTS) && inside.ends_with(".js"))?;
        let file = FramePath::clean(&format!("{}{inside}", Self::BUILT))
            .filter(|file| file.starts_with(Self::BUILT))?;
        Some(Frame {
            filename: Some(file),
            lineno: Some(u64::from(frame.line)),
            colno: Some(u64::from(frame.column)),
            function: frame
                .function
                .clone()
                .filter(|name| Self::is_function(name)),
            ..Default::default()
        })
    }

    // A name as code writes it. Words with a space between them are text, unless they are one of
    // the few forms that a browser adds.
    fn is_function(name: &str) -> bool {
        if name.len() > Self::LONGEST_NAME {
            return false;
        }
        if matches!(name, "global code" | "module code" | "eval code") {
            return true;
        }
        let name = name.strip_prefix("async ").unwrap_or(name);
        let name = ["new ", "get ", "set "]
            .iter()
            .find_map(|word| name.strip_prefix(word))
            .unwrap_or(name);
        // Chromium adds the name of the property under which a function was called.
        let (name, alias) = match name.strip_suffix(']').and_then(|n| n.split_once(" [as ")) {
            Some((name, alias)) => (name, Some(alias)),
            None => (name, None),
        };
        name.split('.')
            .all(|part| part == "<anonymous>" || Self::is_identifier(part))
            && alias.is_none_or(Self::is_identifier)
    }

    fn is_identifier(part: &str) -> bool {
        let mut signs = part.chars();
        let first = signs
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic() || "_$#".contains(c));
        first && signs.all(|c| c.is_ascii_alphanumeric() || "_$".contains(c))
    }
}
