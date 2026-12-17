/**
 * Mapping of standard browser `KeyboardEvent.code` values to Linux evdev
 * keycodes (KEY_* from linux/input-event-codes.h).
 *
 * Used to translate browser keyboard events into the 34-byte keyboard
 * packets (packet type 0x80) consumed by stratusd.
 */

export const KEY_ESC = 1
export const KEY_1 = 2
export const KEY_2 = 3
export const KEY_3 = 4
export const KEY_4 = 5
export const KEY_5 = 6
export const KEY_6 = 7
export const KEY_7 = 8
export const KEY_8 = 9
export const KEY_9 = 10
export const KEY_0 = 11
export const KEY_MINUS = 12
export const KEY_EQUAL = 13
export const KEY_BACKSPACE = 14
export const KEY_TAB = 15
export const KEY_Q = 16
export const KEY_W = 17
export const KEY_E = 18
export const KEY_R = 19
export const KEY_T = 20
export const KEY_Y = 21
export const KEY_U = 22
export const KEY_I = 23
export const KEY_O = 24
export const KEY_P = 25
export const KEY_LEFTBRACE = 26
export const KEY_RIGHTBRACE = 27
export const KEY_ENTER = 28
export const KEY_LEFTCTRL = 29
export const KEY_A = 30
export const KEY_S = 31
export const KEY_D = 32
export const KEY_F = 33
export const KEY_G = 34
export const KEY_H = 35
export const KEY_J = 36
export const KEY_K = 37
export const KEY_L = 38
export const KEY_SEMICOLON = 39
export const KEY_APOSTROPHE = 40
export const KEY_GRAVE = 41
export const KEY_LEFTSHIFT = 42
export const KEY_BACKSLASH = 43
export const KEY_Z = 44
export const KEY_X = 45
export const KEY_C = 46
export const KEY_V = 47
export const KEY_B = 48
export const KEY_N = 49
export const KEY_M = 50
export const KEY_COMMA = 51
export const KEY_DOT = 52
export const KEY_SLASH = 53
export const KEY_RIGHTSHIFT = 54
export const KEY_KPASTERISK = 55
export const KEY_LEFTALT = 56
export const KEY_SPACE = 57
export const KEY_CAPSLOCK = 58
export const KEY_F1 = 59
export const KEY_F2 = 60
export const KEY_F3 = 61
export const KEY_F4 = 62
export const KEY_F5 = 63
export const KEY_F6 = 64
export const KEY_F7 = 65
export const KEY_F8 = 66
export const KEY_F9 = 67
export const KEY_F10 = 68
export const KEY_NUMLOCK = 69
export const KEY_SCROLLLOCK = 70
export const KEY_KP7 = 71
export const KEY_KP8 = 72
export const KEY_KP9 = 73
export const KEY_KPMINUS = 74
export const KEY_KP4 = 75
export const KEY_KP5 = 76
export const KEY_KP6 = 77
export const KEY_KPPLUS = 78
export const KEY_KP1 = 79
export const KEY_KP2 = 80
export const KEY_KP3 = 81
export const KEY_KP0 = 82
export const KEY_KPDOT = 83
export const KEY_102ND = 86
export const KEY_F11 = 87
export const KEY_F12 = 88
export const KEY_KPENTER = 96
export const KEY_RIGHTCTRL = 97
export const KEY_KPSLASH = 98
export const KEY_SYSRQ = 99
export const KEY_RIGHTALT = 100
export const KEY_HOME = 102
export const KEY_UP = 103
export const KEY_PAGEUP = 104
export const KEY_LEFT = 105
export const KEY_RIGHT = 106
export const KEY_END = 107
export const KEY_DOWN = 108
export const KEY_PAGEDOWN = 109
export const KEY_INSERT = 110
export const KEY_DELETE = 111
export const KEY_MUTE = 113
export const KEY_VOLUMEDOWN = 114
export const KEY_VOLUMEUP = 115
export const KEY_LEFTMETA = 125
export const KEY_RIGHTMETA = 126
export const KEY_CONTEXT_MENU = 127

const CODE_TO_EODEV: Record<string, number> = {
  Escape: KEY_ESC,

  Digit1: KEY_1,
  Digit2: KEY_2,
  Digit3: KEY_3,
  Digit4: KEY_4,
  Digit5: KEY_5,
  Digit6: KEY_6,
  Digit7: KEY_7,
  Digit8: KEY_8,
  Digit9: KEY_9,
  Digit0: KEY_0,

  Minus: KEY_MINUS,
  Equal: KEY_EQUAL,
  Backspace: KEY_BACKSPACE,
  Tab: KEY_TAB,

  KeyQ: KEY_Q,
  KeyW: KEY_W,
  KeyE: KEY_E,
  KeyR: KEY_R,
  KeyT: KEY_T,
  KeyY: KEY_Y,
  KeyU: KEY_U,
  KeyI: KEY_I,
  KeyO: KEY_O,
  KeyP: KEY_P,

  BracketLeft: KEY_LEFTBRACE,
  BracketRight: KEY_RIGHTBRACE,
  Enter: KEY_ENTER,
  ControlLeft: KEY_LEFTCTRL,

  KeyA: KEY_A,
  KeyS: KEY_S,
  KeyD: KEY_D,
  KeyF: KEY_F,
  KeyG: KEY_G,
  KeyH: KEY_H,
  KeyJ: KEY_J,
  KeyK: KEY_K,
  KeyL: KEY_L,

  Semicolon: KEY_SEMICOLON,
  Quote: KEY_APOSTROPHE,
  Backquote: KEY_GRAVE,
  ShiftLeft: KEY_LEFTSHIFT,
  Backslash: KEY_BACKSLASH,

  KeyZ: KEY_Z,
  KeyX: KEY_X,
  KeyC: KEY_C,
  KeyV: KEY_V,
  KeyB: KEY_B,
  KeyN: KEY_N,
  KeyM: KEY_M,

  Comma: KEY_COMMA,
  Period: KEY_DOT,
  Slash: KEY_SLASH,
  ShiftRight: KEY_RIGHTSHIFT,
  NumpadMultiply: KEY_KPASTERISK,
  AltLeft: KEY_LEFTALT,
  Space: KEY_SPACE,
  CapsLock: KEY_CAPSLOCK,

  F1: KEY_F1,
  F2: KEY_F2,
  F3: KEY_F3,
  F4: KEY_F4,
  F5: KEY_F5,
  F6: KEY_F6,
  F7: KEY_F7,
  F8: KEY_F8,
  F9: KEY_F9,
  F10: KEY_F10,

  NumLock: KEY_NUMLOCK,
  ScrollLock: KEY_SCROLLLOCK,

  Numpad7: KEY_KP7,
  Numpad8: KEY_KP8,
  Numpad9: KEY_KP9,
  NumpadSubtract: KEY_KPMINUS,
  Numpad4: KEY_KP4,
  Numpad5: KEY_KP5,
  Numpad6: KEY_KP6,
  NumpadAdd: KEY_KPPLUS,
  Numpad1: KEY_KP1,
  Numpad2: KEY_KP2,
  Numpad3: KEY_KP3,
  Numpad0: KEY_KP0,
  NumpadDecimal: KEY_KPDOT,

  IntlBackslash: KEY_102ND,
  F11: KEY_F11,
  F12: KEY_F12,

  NumpadEnter: KEY_KPENTER,
  ControlRight: KEY_RIGHTCTRL,
  NumpadDivide: KEY_KPSLASH,
  PrintScreen: KEY_SYSRQ,
  AltRight: KEY_RIGHTALT,

  Home: KEY_HOME,
  ArrowUp: KEY_UP,
  PageUp: KEY_PAGEUP,
  ArrowLeft: KEY_LEFT,
  ArrowRight: KEY_RIGHT,
  End: KEY_END,
  ArrowDown: KEY_DOWN,
  PageDown: KEY_PAGEDOWN,
  Insert: KEY_INSERT,
  Delete: KEY_DELETE,

  MetaLeft: KEY_LEFTMETA,
  MetaRight: KEY_RIGHTMETA,
  ContextMenu: KEY_CONTEXT_MENU,
}

/**
 * Browser codes that should still be forwarded to the host but must NOT be
 * preventDefault-ed in the browser (reserved by the browser/OS).
 */
export const BROWSER_RESERVED_CODES = new Set(["F11", "F12"])

/**
 * Resolve a browser `KeyboardEvent.code` to an evdev keycode,
 * or undefined when the code has no mapping.
 */
export function lookupEvdevKeycode(code: string): number | undefined {
  return CODE_TO_EODEV[code]
}

/**
 * True when this browser key code can be translated to evdev.
 */
export function isMappedKeyCode(code: string): boolean {
  return code in CODE_TO_EODEV
}