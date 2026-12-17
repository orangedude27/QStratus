import { describe, it, expect } from "vitest"

import {
  encodeKeyboardPacket,
  encodeMousePacket,
  normalizeAbsoluteCoordinate,
  clampInt,
  INPUT_PACKET_SIZE,
  PACKET_TYPE_KEYBOARD,
  PACKET_TYPE_MOUSE,
  KEY_VALUE_KEYUP,
  KEY_VALUE_KEYDOWN,
  KEY_VALUE_REPEAT,
  MOUSE_BUTTON_LEFT,
  MOUSE_BUTTON_RIGHT,
  MOUSE_BUTTON_MIDDLE,
  MOUSE_BUTTON_SIDE,
  MOUSE_BUTTON_EXTRA,
  MOUSE_FLAG_HAS_ABS,
  MOUSE_FLAG_HAS_REL,
  MAX_ABSOLUTE_COORDINATE,
  MAX_WHEEL_TICKS,
} from "@/lib/transport/utils/kbmPackets"

function tailIsZero(packet: Uint8Array, fromIndex: number) {
  for (let index = fromIndex; index < packet.length; index += 1) {
    if (packet[index] !== 0) {
      return false
    }
  }
  return true
}

describe("encodeKeyboardPacket", () => {
  it("produces a 34-byte packet with type 0x80", () => {
    const packet = encodeKeyboardPacket(17, KEY_VALUE_KEYDOWN) // KEY_W

    expect(packet).toBeInstanceOf(Uint8Array)
    expect(packet.length).toBe(INPUT_PACKET_SIZE)
    expect(packet.length).toBe(34)
    expect(packet[0]).toBe(0x80)
    expect(packet[0]).toBe(PACKET_TYPE_KEYBOARD)
  })

  it("encodes the evdev keycode as uint16 LE", () => {
    const packet = encodeKeyboardPacket(0x0102, KEY_VALUE_KEYDOWN)

    expect(packet[1]).toBe(0x02)
    expect(packet[2]).toBe(0x01)
  })

  it("encodes keydown, keyup, and repeat values", () => {
    expect(encodeKeyboardPacket(1, KEY_VALUE_KEYDOWN)[3]).toBe(1)
    expect(encodeKeyboardPacket(1, KEY_VALUE_KEYUP)[3]).toBe(0)
    expect(encodeKeyboardPacket(1, KEY_VALUE_REPEAT)[3]).toBe(2)
  })

  it("zero-pads the remaining bytes", () => {
    const packet = encodeKeyboardPacket(57, KEY_VALUE_KEYDOWN) // KEY_SPACE

    expect(tailIsZero(packet, 4)).toBe(true)
  })

  it("handles large keycodes near the uint16 limit", () => {
    const packet = encodeKeyboardPacket(65535, KEY_VALUE_KEYUP)

    expect(packet[1]).toBe(0xff)
    expect(packet[2]).toBe(0xff)
  }
)
})

describe("encodeMousePacket", () => {
  it("produces a 34-byte packet with type 0x81", () => {
    const packet = encodeMousePacket({
      absX: 100,
      absY: 200,
      buttons: MOUSE_BUTTON_LEFT,
      hasAbs: true,
    })

    expect(packet).toBeInstanceOf(Uint8Array)
    expect(packet.length).toBe(34)
    expect(packet[0]).toBe(0x81)
    expect(packet[0]).toBe(PACKET_TYPE_MOUSE)
  })

  it("encodes abs_x and abs_y as uint16 LE", () => {
    const packet = encodeMousePacket({
      absX: 0x0102,
      absY: 0x0304,
      hasAbs: true,
    })

    expect(packet[1]).toBe(0x02)
    expect(packet[2]).toBe(0x01)
    expect(packet[3]).toBe(0x04)
    expect(packet[4]).toBe(0x03)
  })

  it("encodes the button bitmask", () => {
    const all =
      MOUSE_BUTTON_LEFT |
      MOUSE_BUTTON_RIGHT |
      MOUSE_BUTTON_MIDDLE |
      MOUSE_BUTTON_SIDE |
      MOUSE_BUTTON_EXTRA

    expect(encodeMousePacket({ buttons: MOUSE_BUTTON_LEFT })[5]).toBe(0b00000001)
    expect(encodeMousePacket({ buttons: MOUSE_BUTTON_RIGHT })[5]).toBe(0b00000010)
    expect(encodeMousePacket({ buttons: MOUSE_BUTTON_MIDDLE })[5]).toBe(0b00000100)
    expect(encodeMousePacket({ buttons: MOUSE_BUTTON_SIDE })[5]).toBe(0b00001000)
    expect(encodeMousePacket({ buttons: MOUSE_BUTTON_EXTRA })[5]).toBe(0b00010000)
    expect(encodeMousePacket({ buttons: all })[5]).toBe(0b00011111)
  })

  it("encodes wheel_y and wheel_x as int8 (positive wheel_y = scroll up)", () => {
    expect(encodeMousePacket({ wheelY: 3 })[6]).toBe(3)
    expect(encodeMousePacket({ wheelY: -3 })[6]).toBe(0xfd) // -3 as int8
    expect(encodeMousePacket({ wheelX: -127 })[7]).toBe(0x81) // -127 as int8
    expect(encodeMousePacket({ wheelX: 5 })[7]).toBe(5)
  })

  it("clamps wheel values to -127..127", () => {
    expect(encodeMousePacket({ wheelY: 1000 })[6]).toBe(127)
    expect(encodeMousePacket({ wheelY: -1000 })[6]).toBe(0x81) // -127
    expect(encodeMousePacket({ wheelX: 1000 })[7]).toBe(127)
  })

  it("encodes flags with has_abs and has_rel bits", () => {
    expect(encodeMousePacket({ absX: 1, absY: 2 })[8]).toBe(MOUSE_FLAG_HAS_ABS)
    expect(encodeMousePacket({ relX: 1, relY: 2 })[8]).toBe(MOUSE_FLAG_HAS_REL)
    expect(
      encodeMousePacket({ absX: 1, absY: 2, relX: 3, relY: 4 })[8],
    ).toBe(MOUSE_FLAG_HAS_ABS | MOUSE_FLAG_HAS_REL)
    expect(encodeMousePacket({})[8]).toBe(0)
  })

  it("encodes rel_x and rel_y as int16 LE including negatives", () => {
    const packet = encodeMousePacket({ relX: -2, relY: 0x0102 })

    // -2 as int16 LE = 0xFFFE
    expect(packet[9]).toBe(0xfe)
    expect(packet[10]).toBe(0xff)
    expect(packet[11]).toBe(0x02)
    expect(packet[12]).toBe(0x01)
  })

  it("zero-pads the tail bytes", () => {
    const packet = encodeMousePacket({
      absX: 10,
      absY: 20,
      buttons: MOUSE_BUTTON_LEFT,
      hasAbs: true,
    })

    expect(tailIsZero(packet, 13)).toBe(true)
  })

  it("clamps absolute coordinates to 0..32767", () => {
    const packet = encodeMousePacket({
      absX: 100000,
      absY: -50,
      hasAbs: true,
    })

    const view = new DataView(packet.buffer)
    expect(view.getUint16(1, true)).toBe(MAX_ABSOLUTE_COORDINATE)
    expect(view.getUint16(3, true)).toBe(0)
  })
})

describe("normalizeAbsoluteCoordinate", () => {
  it("normalizes client coordinates against a rect", () => {
    // Point at 25% across a 800px-wide rect starting at x=0.
    expect(normalizeAbsoluteCoordinate(200, 0, 800)).toBe(
      Math.round(0.25 * MAX_ABSOLUTE_COORDINATE),
    )
  })

  it("accounts for rect offset", () => {
    expect(normalizeAbsoluteCoordinate(500, 100, 800)).toBe(
      Math.round(0.5 * MAX_ABSOLUTE_COORDINATE),
    )
  })

  it("clamps to the 0..32767 range", () => {
    expect(normalizeAbsoluteCoordinate(-100, 0, 800)).toBe(0)
    expect(normalizeAbsoluteCoordinate(5000, 0, 800)).toBe(
      MAX_ABSOLUTE_COORDINATE,
    )
  })

  it("returns 0 for degenerate rects", () => {
    expect(normalizeAbsoluteCoordinate(10, 0, 0)).toBe(0)
  })
})

describe("clampInt", () => {
  it("clamps, rounds, and guards non-finite values", () => {
    expect(clampInt(5, 0, 10)).toBe(5)
    expect(clampInt(-5, 0, 10)).toBe(0)
    expect(clampInt(15, 0, 10)).toBe(10)
    expect(clampInt(4.6, 0, 10)).toBe(5)
    expect(clampInt(Number.NaN, 3, 10)).toBe(3)
    expect(clampInt(Number.POSITIVE_INFINITY, -MAX_WHEEL_TICKS, MAX_WHEEL_TICKS)).toBe(
      MAX_WHEEL_TICKS,
    )
  })
})