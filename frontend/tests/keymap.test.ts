import { describe, it, expect } from "vitest"

import {
  lookupEvdevKeycode,
  isMappedKeyCode,
  BROWSER_RESERVED_CODES,
} from "@/lib/transport/utils/keymap"

describe("keymap", () => {
  it("maps basic keys to evdev keycodes", () => {
    expect(lookupEvdevKeycode("Escape")).toBe(1) // KEY_ESC
    expect(lookupEvdevKeycode("Digit1")).toBe(2) // KEY_1
    expect(lookupEvdevKeycode("Digit9")).toBe(10) // KEY_9
    expect(lookupEvdevKeycode("Digit0")).toBe(11) // KEY_0
    expect(lookupEvdevKeycode("Enter")).toBe(28) // KEY_ENTER
    expect(lookupEvdevKeycode("Space")).toBe(57) // KEY_SPACE
    expect(lookupEvdevKeycode("Tab")).toBe(15) // KEY_TAB
    expect(lookupEvdevKeycode("Backspace")).toBe(14) // KEY_BACKSPACE
  })

  it("maps WASD to evdev keycodes", () => {
    expect(lookupEvdevKeycode("KeyW")).toBe(17) // KEY_W
    expect(lookupEvdevKeycode("KeyA")).toBe(30) // KEY_A
    expect(lookupEvdevKeycode("KeyS")).toBe(31) // KEY_S
    expect(lookupEvdevKeycode("KeyD")).toBe(32) // KEY_D
  })

  it("maps modifiers", () => {
    expect(lookupEvdevKeycode("ShiftLeft")).toBe(42) // KEY_LEFTSHIFT
    expect(lookupEvdevKeycode("ShiftRight")).toBe(54) // KEY_RIGHTSHIFT
    expect(lookupEvdevKeycode("ControlLeft")).toBe(29) // KEY_LEFTCTRL
    expect(lookupEvdevKeycode("ControlRight")).toBe(97) // KEY_RIGHTCTRL
    expect(lookupEvdevKeycode("AltLeft")).toBe(56) // KEY_LEFTALT
    expect(lookupEvdevKeycode("AltRight")).toBe(100) // KEY_RIGHTALT
    expect(lookupEvdevKeycode("MetaLeft")).toBe(125) // KEY_LEFTMETA
    expect(lookupEvdevKeycode("MetaRight")).toBe(126) // KEY_RIGHTMETA
  })

  it("maps punctuation and symbols", () => {
    expect(lookupEvdevKeycode("Minus")).toBe(12)
    expect(lookupEvdevKeycode("Equal")).toBe(13)
    expect(lookupEvdevKeycode("BracketLeft")).toBe(26)
    expect(lookupEvdevKeycode("BracketRight")).toBe(27)
    expect(lookupEvdevKeycode("Backslash")).toBe(43)
    expect(lookupEvdevKeycode("Semicolon")).toBe(39)
    expect(lookupEvdevKeycode("Quote")).toBe(40)
    expect(lookupEvdevKeycode("Backquote")).toBe(41)
    expect(lookupEvdevKeycode("Comma")).toBe(51)
    expect(lookupEvdevKeycode("Period")).toBe(52)
    expect(lookupEvdevKeycode("Slash")).toBe(53)
  })

  it("maps arrows and navigation keys", () => {
    expect(lookupEvdevKeycode("ArrowUp")).toBe(103)
    expect(lookupEvdevKeycode("ArrowDown")).toBe(108)
    expect(lookupEvdevKeycode("ArrowLeft")).toBe(105)
    expect(lookupEvdevKeycode("ArrowRight")).toBe(106)
    expect(lookupEvdevKeycode("Home")).toBe(102)
    expect(lookupEvdevKeycode("End")).toBe(107)
    expect(lookupEvdevKeycode("PageUp")).toBe(104)
    expect(lookupEvdevKeycode("PageDown")).toBe(109)
    expect(lookupEvdevKeycode("Insert")).toBe(110)
    expect(lookupEvdevKeycode("Delete")).toBe(111)
  })

  it("maps function keys", () => {
    expect(lookupEvdevKeycode("F1")).toBe(59)
    expect(lookupEvdevKeycode("F5")).toBe(63)
    expect(lookupEvdevKeycode("F10")).toBe(68)
    expect(lookupEvdevKeycode("F11")).toBe(87)
    expect(lookupEvdevKeycode("F12")).toBe(88)
  })

  it("maps numpad keys", () => {
    expect(lookupEvdevKeycode("Numpad0")).toBe(82)
    expect(lookupEvdevKeycode("Numpad1")).toBe(79)
    expect(lookupEvdevKeycode("Numpad5")).toBe(76)
    expect(lookupEvdevKeycode("Numpad9")).toBe(73)
    expect(lookupEvdevKeycode("NumpadAdd")).toBe(78)
    expect(lookupEvdevKeycode("NumpadSubtract")).toBe(74)
    expect(lookupEvdevKeycode("NumpadMultiply")).toBe(55)
    expect(lookupEvdevKeycode("NumpadDivide")).toBe(98)
    expect(lookupEvdevKeycode("NumpadDecimal")).toBe(83)
    expect(lookupEvdevKeycode("NumpadEnter")).toBe(96)
  })

  it("covers every letter and digit", () => {
    for (let index = 0; index <= 9; index += 1) {
      const digit = index === 0 ? "Digit0" : `Digit${index}`
      expect(lookupEvdevKeycode(digit)).toBeDefined()
    }

    for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
      expect(lookupEvdevKeycode(`Key${letter}`)).toBeDefined()
    }
  })

  it("assigns unique evdev keycodes to each mapped browser code", () => {
    const seen = new Map<number, string>()

    const codes = [
      "Escape", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6",
      "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal", "Backspace",
      "Tab", "Enter", "Space", "ShiftLeft", "ShiftRight", "ControlLeft",
      "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "CapsLock",
      ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => `Key${letter}`),
      "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
      "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End",
      "PageUp", "PageDown", "Insert", "Delete",
      "Numpad0", "Numpad1", "Numpad2", "Numpad3", "Numpad4", "Numpad5",
      "Numpad6", "Numpad7", "Numpad8", "Numpad9", "NumpadAdd",
      "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal",
      "NumpadEnter",
    ]

    for (const code of codes) {
      const keycode = lookupEvdevKeycode(code)
      expect(keycode).toBeDefined()
      expect(seen.has(keycode!)).toBe(false)
      seen.set(keycode!, code)
    }
  })

  it("returns undefined for unmapped codes", () => {
    expect(lookupEvdevKeycode("F13")).toBeUndefined()
    expect(lookupEvdevKeycode("LangLeft")).toBeUndefined()
    expect(lookupEvdevKeycode("")).toBeUndefined()
  })

  it("isMappedKeyCode reflects lookup results", () => {
    expect(isMappedKeyCode("KeyA")).toBe(true)
    expect(isMappedKeyCode("NotARealCode")).toBe(false)
  })

  it("reserves F11 and F12 from browser preventDefault", () => {
    expect(BROWSER_RESERVED_CODES.has("F11")).toBe(true)
    expect(BROWSER_RESERVED_CODES.has("F12")).toBe(true)
    expect(BROWSER_RESERVED_CODES.has("F5")).toBe(false)
    expect(BROWSER_RESERVED_CODES.has("Tab")).toBe(false)
  })
})