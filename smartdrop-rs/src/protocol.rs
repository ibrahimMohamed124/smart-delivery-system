//! Allocation-free protocol parsing shared by firmware and host tests.
//!
//! Real QR contents remain raw tokens. D/P/R is only a local simulation-mode
//! selector and is never forwarded to the backend.

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Operation {
    Deposit,
    Pickup,
    Return,
}

impl Operation {
    pub const fn scan_path(self) -> &'static str {
        match self {
            Self::Deposit => "/api/lockers/deposit-scan/",
            Self::Pickup => "/api/lockers/pickup-scan/",
            Self::Return => "/api/lockers/return-scan/",
        }
    }

    pub fn confirmation_path(self, public_id: &str, output: &mut [u8]) -> Option<usize> {
        // Order public IDs are UUIDs in the backend. Reject other values so a
        // malformed server/simulator response cannot inject path segments.
        if !is_uuid(public_id) {
            return None;
        }

        let prefix = match self {
            Self::Deposit => "/api/orders/",
            Self::Pickup | Self::Return => "/api/lockers/orders/",
        };
        let suffix = match self {
            Self::Deposit => "/deposit/",
            Self::Pickup => "/confirm-collection/",
            Self::Return => "/confirm-return/",
        };

        let mut cursor = append(output, 0, prefix.as_bytes())?;
        cursor = append(output, cursor, public_id.as_bytes())?;
        append(output, cursor, suffix.as_bytes())
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct ScanCommand<'a> {
    pub operation: Operation,
    pub raw_token: &'a str,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct SimApproval<'a> {
    pub drawer_number: u8,
    pub order_public_id: &'a str,
}

/// Parse `D:<raw-token>`, `P:<raw-token>`, or `R:<raw-token>`.
/// The raw token is returned unchanged and is never interpreted locally.
pub fn parse_scan_line(line: &str) -> Option<ScanCommand<'_>> {
    let line = line.trim_end_matches(&['\r', '\n'][..]);
    let (mode, token) = line.split_once(':')?;
    if token.is_empty() || token.len() > 192 || token.bytes().any(|b| b.is_ascii_control()) {
        return None;
    }

    let operation = match mode {
        "D" => Operation::Deposit,
        "P" => Operation::Pickup,
        "R" => Operation::Return,
        _ => return None,
    };

    Some(ScanCommand { operation, raw_token: token })
}

/// Wokwi-only fake backend response: `AUTH:<drawer 1..3>:<order UUID>`.
/// This is not part of the production protocol and must never be enabled on hardware.
pub fn parse_sim_approval(line: &str) -> Option<SimApproval<'_>> {
    let mut fields = line
        .trim_end_matches(&['\r', '\n'][..])
        .split(':');
    if fields.next()? != "AUTH" {
        return None;
    }
    let drawer_number: u8 = fields.next()?.parse().ok()?;
    let order_public_id = fields.next()?;
    if fields.next().is_some() || !(1..=3).contains(&drawer_number) || !is_uuid(order_public_id) {
        return None;
    }
    Some(SimApproval { drawer_number, order_public_id })
}

pub fn is_uuid(value: &str) -> bool {
    if value.len() != 36 {
        return false;
    }
    for (index, byte) in value.bytes().enumerate() {
        if matches!(index, 8 | 13 | 18 | 23) {
            if byte != b'-' {
                return false;
            }
        } else if !byte.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}

fn append(output: &mut [u8], cursor: usize, bytes: &[u8]) -> Option<usize> {
    let end = cursor.checked_add(bytes.len())?;
    output.get_mut(cursor..end)?.copy_from_slice(bytes);
    Some(end)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_prefix_is_stripped_but_token_is_preserved() {
        assert_eq!(
            parse_scan_line("D:Raw.Token_123\r\n"),
            Some(ScanCommand {
                operation: Operation::Deposit,
                raw_token: "Raw.Token_123"
            })
        );
        assert_eq!(
            parse_scan_line("P:pickup-token").unwrap().operation,
            Operation::Pickup
        );
        assert_eq!(
            parse_scan_line("R:return-token").unwrap().operation,
            Operation::Return
        );
        assert_eq!(
            parse_scan_line("D: token-with-spaces ").unwrap().raw_token,
            " token-with-spaces "
        );
    }

    #[test]
    fn invalid_scan_lines_are_rejected() {
        assert!(parse_scan_line("X:token").is_none());
        assert!(parse_scan_line("D:").is_none());
        assert!(parse_scan_line("D:bad\ntoken").is_none());
    }

    #[test]
    fn fake_approval_requires_valid_drawer_and_uuid() {
        let approval = parse_sim_approval("AUTH:2:00000000-0000-4000-8000-000000000002").unwrap();
        assert_eq!(approval.drawer_number, 2);
        assert!(
            parse_sim_approval("AUTH:4:00000000-0000-4000-8000-000000000002").is_none()
        );
        assert!(parse_sim_approval("AUTH:2:not-a-uuid").is_none());
    }

    #[test]
    fn confirmation_routes_match_backend_contract() {
        let mut buffer = [0_u8; 128];
        let order_id = "00000000-0000-4000-8000-000000000002";
        assert_eq!(Operation::Deposit.scan_path(), "/api/lockers/deposit-scan/");
        assert_eq!(Operation::Pickup.scan_path(), "/api/lockers/pickup-scan/");
        assert_eq!(Operation::Return.scan_path(), "/api/lockers/return-scan/");
        let n = Operation::Deposit.confirmation_path(order_id, &mut buffer).unwrap();
        assert_eq!(
            &buffer[..n],
            b"/api/orders/00000000-0000-4000-8000-000000000002/deposit/"
        );
        let n = Operation::Pickup.confirmation_path(order_id, &mut buffer).unwrap();
        assert_eq!(
            &buffer[..n],
            b"/api/lockers/orders/00000000-0000-4000-8000-000000000002/confirm-collection/"
        );
        let n = Operation::Return.confirmation_path(order_id, &mut buffer).unwrap();
        assert_eq!(
            &buffer[..n],
            b"/api/lockers/orders/00000000-0000-4000-8000-000000000002/confirm-return/"
        );
        assert!(Operation::Deposit.confirmation_path("../admin", &mut buffer).is_none());
    }
}
