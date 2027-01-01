// What a report says about the device. The name that a person gave the device is never read.
#[derive(Debug, Clone)]
pub struct DeviceFacts {
    pub version: String,
    pub system: String,
    pub system_version: String,
    // "phone", "tablet" or "computer".
    pub form: String,
    // The hardware of a phone or a tablet. A computer has none here.
    pub model: Option<String>,
}

impl DeviceFacts {
    // Where a vendor holds the retail name, when the model is only a code.
    const ANDROID_RETAIL_NAMES: [&'static str; 6] = [
        "ro.product.marketname",
        "ro.product.vendor.marketname",
        "ro.vendor.oplus.market.name",
        "ro.oppo.market.name",
        "ro.config.marketing_name",
        "ro.vendor.product.display",
    ];

    #[cfg(target_os = "android")]
    pub fn current() -> Self {
        Self::from_android(Self::system_property)
    }

    #[cfg(target_os = "ios")]
    pub fn current() -> Self {
        Self::from_apple(Self::sysctl)
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    pub fn current() -> Self {
        let system = match std::env::consts::OS {
            "windows" => "Windows",
            "macos" => "macOS",
            _ => "Linux",
        };
        let version = tauri_plugin_os::version().to_string();
        Self::of(system, Some(version), "computer", None)
    }

    pub fn from_android(property: impl Fn(&str) -> Option<String>) -> Self {
        let tablet = property("ro.build.characteristics")
            .is_some_and(|held| held.split(',').any(|part| part == "tablet"));
        let model = Self::ANDROID_RETAIL_NAMES
            .iter()
            .find_map(|name| property(name))
            .or_else(|| property("ro.product.model"));
        Self::of(
            "Android",
            property("ro.build.version.release"),
            if tablet { "tablet" } else { "phone" },
            model,
        )
    }

    // `hw.machine` is the hardware, such as "iPhone17,3".
    pub fn from_apple(sysctl: impl Fn(&str) -> Option<String>) -> Self {
        let model = sysctl("hw.machine");
        let tablet = model.as_deref().is_some_and(|m| m.starts_with("iPad"));
        Self::of(
            if tablet { "iPadOS" } else { "iOS" },
            sysctl("kern.osproductversion"),
            if tablet { "tablet" } else { "phone" },
            model,
        )
    }

    fn of(system: &str, version: Option<String>, form: &str, model: Option<String>) -> Self {
        // A system version is numbers. A system that names itself in words is not known.
        let system_version = version
            .filter(|v| !v.is_empty() && v.chars().all(|c| c.is_ascii_digit() || c == '.'))
            .unwrap_or_else(|| "unknown".to_string());
        Self {
            version: env!("CARGO_PKG_VERSION").to_string(),
            system: system.to_string(),
            system_version,
            form: form.to_string(),
            model,
        }
    }

    #[cfg(target_os = "android")]
    fn system_property(name: &str) -> Option<String> {
        let key = std::ffi::CString::new(name).ok()?;
        let mut value = [0 as libc::c_char; libc::PROP_VALUE_MAX as usize];
        let length = unsafe { libc::__system_property_get(key.as_ptr(), value.as_mut_ptr()) };
        if length <= 0 {
            return None;
        }
        let value = unsafe { std::ffi::CStr::from_ptr(value.as_ptr()) };
        Some(value.to_string_lossy().into_owned())
    }

    #[cfg(target_os = "ios")]
    fn sysctl(name: &str) -> Option<String> {
        let key = std::ffi::CString::new(name).ok()?;
        let mut value = [0u8; 64];
        let mut size: libc::size_t = value.len();
        let read = unsafe {
            libc::sysctlbyname(
                key.as_ptr(),
                value.as_mut_ptr().cast(),
                &mut size,
                std::ptr::null_mut(),
                0,
            )
        };
        if read != 0 {
            return None;
        }
        let end = value.iter().position(|&b| b == 0).unwrap_or(value.len());
        Some(String::from_utf8_lossy(&value[..end]).into_owned())
    }
}
