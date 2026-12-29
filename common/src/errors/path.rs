#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum PathError {
    #[error("the path has an empty part")]
    EmptyPart,
    #[error("the path goes to a parent folder")]
    Parent,
    #[error("the path is not relative to the notebook")]
    Absolute,
    #[error("the path names a drive")]
    DriveLetter,
    #[error("the path holds a NUL character")]
    Nul,
    #[error("the path holds a backslash")]
    Backslash,
    #[error("the path holds a colon")]
    Colon,
    #[error("a part of the path ends with a dot or a space")]
    TrailingDotOrSpace,
    #[error("a part of the path is a Windows device name")]
    DeviceName,
    #[error("the path goes into the git folder")]
    GitFolder,
    #[error("the name holds a character that Windows refuses")]
    BadCharacter,
    #[error("the name holds a path separator")]
    Separator,
}
