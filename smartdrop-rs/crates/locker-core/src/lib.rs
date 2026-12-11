#![no_std]

/// Pure locker domain rules shared by the ESP32 firmware and browser WASM build.
#[repr(u8)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DoorState {
    Closed = 0,
    Open = 1,
    Fault = 2,
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ParcelState {
    Empty = 0,
    Occupied = 1,
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DoorEvent {
    OpenRequested = 0,
    CloseRequested = 1,
}

#[repr(u8)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ParcelEvent {
    Place = 0,
    Remove = 1,
}

pub const INVALID_TRANSITION: u8 = 255;

pub const fn transition_door(current: DoorState, event: DoorEvent) -> Option<DoorState> {
    match (current, event) {
        (DoorState::Closed, DoorEvent::OpenRequested) => Some(DoorState::Open),
        (DoorState::Open, DoorEvent::CloseRequested) => Some(DoorState::Closed),
        _ => None,
    }
}

pub const fn can_change_parcel(door: DoorState, parcel: ParcelState, event: ParcelEvent) -> bool {
    matches!(
        (door, parcel, event),
        (DoorState::Open, ParcelState::Empty, ParcelEvent::Place)
            | (DoorState::Open, ParcelState::Occupied, ParcelEvent::Remove)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn door_only_moves_between_valid_states() {
        assert_eq!(transition_door(DoorState::Closed, DoorEvent::OpenRequested), Some(DoorState::Open));
        assert_eq!(transition_door(DoorState::Open, DoorEvent::CloseRequested), Some(DoorState::Closed));
        assert_eq!(transition_door(DoorState::Open, DoorEvent::OpenRequested), None);
        assert_eq!(transition_door(DoorState::Fault, DoorEvent::OpenRequested), None);
    }

    #[test]
    fn parcel_changes_require_an_open_door_and_expected_occupancy() {
        assert!(can_change_parcel(DoorState::Open, ParcelState::Empty, ParcelEvent::Place));
        assert!(can_change_parcel(DoorState::Open, ParcelState::Occupied, ParcelEvent::Remove));
        assert!(!can_change_parcel(DoorState::Closed, ParcelState::Empty, ParcelEvent::Place));
        assert!(!can_change_parcel(DoorState::Open, ParcelState::Occupied, ParcelEvent::Place));
    }
}
