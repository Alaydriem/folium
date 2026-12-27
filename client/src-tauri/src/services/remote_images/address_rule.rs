use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

// Which addresses a note may load a picture from: public ones only. A note can come from anyone,
// and the app sits inside the home network.
pub struct AddressRule;

impl AddressRule {
    pub fn public(address: IpAddr) -> bool {
        match address {
            IpAddr::V4(address) => Self::public_v4(address),
            IpAddr::V6(address) => Self::public_v6(address),
        }
    }

    fn public_v4(address: Ipv4Addr) -> bool {
        let [a, b, c, _] = address.octets();
        !matches!(
            (a, b, c),
            (0 | 10 | 127, _, _)
                | (100, 64..=127, _)
                | (169, 254, _)
                | (172, 16..=31, _)
                | (192, 0, 0 | 2)
                | (192, 88, 99)
                | (192, 168, _)
                | (198, 18 | 19, _)
                | (198, 51, 100)
                | (203, 0, 113)
                | (224..=255, _, _)
        )
    }

    // Only global unicast, so loopback, link-local, unique-local, multicast, mapped and
    // translated addresses are all out without a rule of their own.
    fn public_v6(address: Ipv6Addr) -> bool {
        let [first, second, ..] = address.segments();
        let global = first & 0xe000 == 0x2000;
        // Protocol assignments (with Teredo), documentation, and 6to4, which names a v4 address.
        let special = (first == 0x2001 && (second < 0x0200 || second == 0x0db8))
            || first == 0x2002
            || (first == 0x3fff && second < 0x1000);
        global && !special
    }
}
