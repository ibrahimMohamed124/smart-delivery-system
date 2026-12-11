#![no_std]

use locker_core::{
    can_change_parcel as core_can_change_parcel,
    transition_door as core_transition_door,
    DoorEvent, DoorState, ParcelEvent, ParcelState, INVALID_TRANSITION,
};

fn door_from_u32(value: u32) -> Option<DoorState> {
    match value {
        0 => Some(DoorState::Closed),
        1 => Some(DoorState::Open),
        2 => Some(DoorState::Fault),
        _ => None,
    }
}

fn parcel_from_u32(value: u32) -> Option<ParcelState> {
    match value {
        0 => Some(ParcelState::Empty),
        1 => Some(ParcelState::Occupied),
        _ => None,
    }
}

/// ABI: current door state (0 closed, 1 open, 2 fault), event (0 open, 1 close).
/// Returns the next state or 255 when the transition is not allowed.
#[unsafe(no_mangle)]
pub extern "C" fn transition_door(current: u32, event: u32) -> u32 {
    let Some(current) = door_from_u32(current) else { return INVALID_TRANSITION as u32 };
    let event = match event {
        0 => DoorEvent::OpenRequested,
        1 => DoorEvent::CloseRequested,
        _ => return INVALID_TRANSITION as u32,
    };
    core_transition_door(current, event)
        .map(|state| state as u32)
        .unwrap_or(INVALID_TRANSITION as u32)
}

/// ABI: door (0/1/2), parcel (0 empty / 1 occupied), action (0 place / 1 remove).
/// Returns 1 when allowed, otherwise 0.
#[unsafe(no_mangle)]
pub extern "C" fn can_change_parcel(door: u32, parcel: u32, action: u32) -> u32 {
    let (Some(door), Some(parcel)) = (door_from_u32(door), parcel_from_u32(parcel)) else {
        return 0;
    };
    let action = match action {
        0 => ParcelEvent::Place,
        1 => ParcelEvent::Remove,
        _ => return 0,
    };
    core_can_change_parcel(door, parcel, action) as u32
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    loop { core::hint::spin_loop(); }
}
