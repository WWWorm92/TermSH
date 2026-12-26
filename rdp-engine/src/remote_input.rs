use ironrdp::{input::{Database, MouseButton, MousePosition, Operation, Scancode, WheelRotations}, pdu::input::fast_path::FastPathInputEvent};
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum InputEvent {
    Move { x: u16, y: u16 },
    Button { x: u16, y: u16, button: u8, down: bool },
    Wheel { x: u16, y: u16, units: i16, vertical: bool },
    Key { scan: u16, down: bool },
    Unicode { codepoint: u32, down: bool },
    ReleaseAll,
    Rendering { enabled: bool },
}

pub fn apply_event(state: &mut Database, event: InputEvent, width: u16, height: u16) -> Vec<FastPathInputEvent> {
    let pos = |x: u16, y: u16| Operation::MouseMove(MousePosition {
        x: x.min(width.saturating_sub(1)), y: y.min(height.saturating_sub(1)),
    });
    let operations = match event {
        InputEvent::Move { x, y } => vec![pos(x, y)],
        InputEvent::Button { x, y, button, down } => {
            let Some(button) = MouseButton::from_web_button(button) else { return Vec::new(); };
            vec![pos(x, y), if down { Operation::MouseButtonPressed(button) } else { Operation::MouseButtonReleased(button) }]
        }
        InputEvent::Wheel { x, y, units, vertical } => vec![
            pos(x, y), Operation::WheelRotations(WheelRotations { is_vertical: vertical, rotation_units: units.clamp(-255, 255) }),
        ],
        InputEvent::Key { scan, down } => {
            if scan == 0 || (scan > 0xff && !(0xe001..=0xe0ff).contains(&scan)) { return Vec::new(); }
            let code = Scancode::from_u16(scan);
            vec![if down { Operation::KeyPressed(code) } else { Operation::KeyReleased(code) }]
        }
        InputEvent::Unicode { codepoint, down } => {
            let Some(c) = char::from_u32(codepoint) else { return Vec::new(); };
            vec![if down { Operation::UnicodeKeyPressed(c) } else { Operation::UnicodeKeyReleased(c) }]
        }
        InputEvent::Rendering { .. } => return Vec::new(),
        InputEvent::ReleaseAll => return state.release_all().into_iter().collect(),
    };
    state.apply(operations).into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use ironrdp::pdu::input::fast_path::KeyboardFlags;
    #[test]
    fn extended_key_press_and_release() {
        let mut state = Database::new();
        let down = apply_event(&mut state, InputEvent::Key { scan: 0xe04b, down: true }, 1280, 720);
        assert!(matches!(down.as_slice(), [FastPathInputEvent::KeyboardEvent(flags, 0x4b)] if flags.contains(KeyboardFlags::EXTENDED) && !flags.contains(KeyboardFlags::RELEASE)));
        let released = apply_event(&mut state, InputEvent::ReleaseAll, 1280, 720);
        assert!(matches!(released.as_slice(), [FastPathInputEvent::KeyboardEvent(flags, 0x4b)] if flags.contains(KeyboardFlags::EXTENDED | KeyboardFlags::RELEASE)));
    }
    #[test]
    fn pointer_clamps_to_desktop_and_releases_button() {
        let mut state = Database::new();
        apply_event(&mut state, InputEvent::Button { x: 900, y: 900, button: 0, down: true }, 100, 80);
        assert_eq!(state.mouse_position().x, 99);
        assert_eq!(state.mouse_position().y, 79);
        assert!(state.is_mouse_button_pressed(MouseButton::Left));
        apply_event(&mut state, InputEvent::ReleaseAll, 100, 80);
        assert!(!state.is_mouse_button_pressed(MouseButton::Left));
    }
}
