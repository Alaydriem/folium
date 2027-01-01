use folium_lib::services::reports::DeviceFacts;

struct Phone;

impl Phone {
    fn property<'a>(held: &'a [(&str, &str)]) -> impl Fn(&str) -> Option<String> + 'a {
        |name| {
            held.iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| value.to_string())
        }
    }
}

#[test]
fn an_android_device_gives_its_retail_name_and_form() {
    let phone = DeviceFacts::from_android(Phone::property(&[
        ("ro.product.model", "CPH2655"),
        ("ro.vendor.oplus.market.name", "OnePlus 13"),
        ("ro.build.version.release", "15"),
        ("ro.build.characteristics", "nosdcard"),
    ]));
    let tablet = DeviceFacts::from_android(Phone::property(&[
        ("ro.product.model", "Pixel Tablet"),
        ("ro.build.characteristics", "tablet,nosdcard"),
    ]));

    assert_eq!(phone.model.as_deref(), Some("OnePlus 13"));
    assert_eq!(
        (phone.system_version.as_str(), phone.form.as_str()),
        ("15", "phone")
    );
    assert_eq!(tablet.model.as_deref(), Some("Pixel Tablet"));
    assert_eq!(tablet.form, "tablet");
}

#[test]
fn an_apple_device_is_a_phone_or_a_tablet_by_its_machine() {
    let ipad = DeviceFacts::from_apple(Phone::property(&[
        ("hw.machine", "iPad14,1"),
        ("kern.osproductversion", "18.1"),
    ]));
    let iphone = DeviceFacts::from_apple(Phone::property(&[("hw.machine", "iPhone17,3")]));

    assert_eq!(
        (ipad.system.as_str(), ipad.form.as_str()),
        ("iPadOS", "tablet")
    );
    assert_eq!(ipad.model.as_deref(), Some("iPad14,1"));
    assert_eq!(
        (iphone.system.as_str(), iphone.form.as_str()),
        ("iOS", "phone")
    );
}
