use std::ffi::{OsStr, OsString};
use std::os::windows::ffi::OsStrExt;
use std::path::Path;

use windows::Win32::System::Registry::{
    HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegGetValueW, RegSetKeyValueW,
};
use windows::Win32::UI::Shell::{SHCNE_ASSOCCHANGED, SHCNF_IDLIST, SHChangeNotify};
use windows::core::HSTRING;

// Offers Folium to Windows for Markdown files. Which program opens them stays the choice of
// the person, so no default of an ending is written.
pub struct MarkdownFiles {
    base: String,
}

impl MarkdownFiles {
    // The choice of the person names this, so it stays the same in each version.
    const TYPE: &str = "Folium.Markdown";
    const ENDINGS: [&str; 2] = [".md", ".markdown"];
    // The empty name is the default value of a key.
    const DEFAULT: &str = "";

    // The key of the current user that holds all the keys.
    pub fn new(base: &str) -> Self {
        Self {
            base: base.to_string(),
        }
    }

    // True when something was not yet as it has to be.
    pub fn register(&self, program: &Path) -> Result<bool, anyhow::Error> {
        let mut changed = false;
        for (key, name, value) in self.values(program) {
            changed |= self.write(&key, &name, &value)?;
        }
        if changed {
            unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
        }
        Ok(changed)
    }

    // Each value as its key, its name and its text.
    fn values(&self, program: &Path) -> Vec<(String, String, OsString)> {
        let file_type = format!(r"Classes\{}", Self::TYPE);
        let capabilities = r"Folium\Capabilities";
        let mut command = Self::quoted(program);
        command.push(r#" "%1""#);
        let mut icon = Self::quoted(program);
        icon.push(",0");

        let mut values = vec![
            (
                file_type.clone(),
                Self::DEFAULT.into(),
                "Markdown file".into(),
            ),
            (
                format!(r"{file_type}\DefaultIcon"),
                Self::DEFAULT.into(),
                icon,
            ),
            (
                format!(r"{file_type}\shell\open\command"),
                Self::DEFAULT.into(),
                command,
            ),
            (
                capabilities.into(),
                "ApplicationName".into(),
                "Folium".into(),
            ),
            (
                capabilities.into(),
                "ApplicationDescription".into(),
                "Notes in Markdown files".into(),
            ),
        ];
        for ending in Self::ENDINGS {
            values.push((
                format!(r"Classes\{ending}\OpenWithProgids"),
                Self::TYPE.into(),
                OsString::new(),
            ));
            values.push((
                format!(r"{capabilities}\FileAssociations"),
                ending.into(),
                Self::TYPE.into(),
            ));
        }
        // Last, so that Windows finds the rest once it knows of Folium.
        values.push((
            "RegisteredApplications".into(),
            "Folium".into(),
            format!(r"{}\{capabilities}", self.base).into(),
        ));
        values
    }

    fn quoted(program: &Path) -> OsString {
        let mut quoted = OsString::from("\"");
        quoted.push(program);
        quoted.push("\"");
        quoted
    }

    fn write(&self, key: &str, name: &str, value: &OsStr) -> Result<bool, anyhow::Error> {
        let key = HSTRING::from(format!(r"{}\{key}", self.base));
        let name = HSTRING::from(name);
        let wanted: Vec<u16> = value.encode_wide().chain([0]).collect();
        let bytes = u32::try_from(std::mem::size_of_val(wanted.as_slice()))?;

        // A longer value does not fit, and so it reads as another one.
        let mut found = vec![0u16; wanted.len()];
        let mut size = bytes;
        let read = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                &key,
                &name,
                RRF_RT_REG_SZ,
                None,
                Some(found.as_mut_ptr().cast()),
                Some(&mut size),
            )
        };
        if read.is_ok() && size == bytes && found == wanted {
            return Ok(false);
        }

        unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                &key,
                &name,
                REG_SZ.0,
                Some(wanted.as_ptr().cast()),
                bytes,
            )
        }
        .ok()?;
        Ok(true)
    }
}
