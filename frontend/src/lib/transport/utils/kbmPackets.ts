/**
 * Encoders for the shared 34-byte input packet protocol used on the
 * WebTransport input stream.
 *
 * - Byte 0 in 0x00..0x07: gamepad packet (encoded by inputStream.ts).
 * - Byte 0 == 0x80: keyboard event packet (zero-padded to 34 bytes).
 * - Byte 0 == 0x81: mouse event packet (zero-padded to 34 bytes).
 */

export const INPUT_PACKET_SIZE = 34

export const PACKET_TYPE_GAMEPAD_MIN = 0x00
export const PACKET_TYPE_GAMEPAD_MAX = 0x07
export const PACKET_TYPE_KEYBOARD = 0x80
export const PACKET_TYPE_MOUSE = 0x81

/** evdev key event values (byte 3 of a keyboard packet). */
export const KEY_VALUE_KEYUP = 0
export const KEY_VALUE_KEYDOWN = 1
export const KEY_VALUE_REPEAT = 2

/** Mouse button bitmask (byte 5 of a mouse packet). */
export const MOUSE_BUTTON_LEFT = 1 << 0
export const MOUSE_BUTTON_RIGHT = 1 << 1
export const MOUSE_BUTTON_MIDDLE = 1 << 2
export const MOUSE_BUTTON_SIDE = 1 << 3
export const MOUSE_BUTTON_EXTRA = 1 << 4

/** Mouse flags (byte 8 of a mouse packet). */
export const MOUSE_FLAG_HAS_ABS = 1 << 0
export const MOUSE_FLAG_HAS_REL = 1 << 1

export const MAX_ABSOLUTE_COORDINATE = 32767
export const MAX_WHEEL_TICKS = 127
export const MIN_INT16 = -32768
export const MAX_INT16 = 32767

export function clampInt(
  value: number,
  min: number,
  max: number,
): number {
  if (Number.isNaN(value)) {
    return min
  }
  if (value === Number.POSITIVE_INFINITY) {
    return max
  }
  if (value === Number.NEGATIVE_INFINITY) {
    return min
  }
  return Math.max(min, Math.min(max, Math.round(value)))
}

/**
 * Encode a 34-byte keyboard packet (type 0x80):
 * - bytes 1..2: uint16 LE evdev keycode
 * - byte 3: uint8 value (0 = keyup, 1 = keydown, 2 = repeat)
 * - remaining bytes: zero
 */
export function encodeKeyboardPacket(
  keycode: number,
  value: number,
): Uint8Array {
  const packet = new Uint8Array(INPUT_PACKET_SIZE)
  const view = new DataView(packet.buffer)

  view.setUint8(0, PACKET_TYPE_KEYBOARD)
  view.setUint16(1, clampInt(keycode, 0, 0xffff), true)
  view.setUint8(3, clampInt(value, 0, 0xff))

  return packet
}

export type MousePacketInput = {
  /** Normalized absolute X (0..32767) relative to the video element. */
  absX?: number
  /** Normalized absolute Y (0..32767) relative to the video element. */
  absY?: number
  /** Mouse button bitmask (MOUSE_BUTTON_*). */
  buttons?: number
  /** Vertical scroll ticks, positive = scroll up / zoom in. */
  wheelY?: number
  /** Horizontal scroll ticks. */
  wheelX?: number
  /** Relative movement X (pointer-lock mode). */
  relX?: number
  /** Relative movement Y (pointer-lock mode). */
  relY?: number
  /** Explicit has_abs flag; inferred when omitted. */
  hasAbs?: boolean
  /** Explicit has_rel flag; inferred when omitted. */
  hasRel?: boolean
}

/**
 * Encode a 34-byte mouse packet (type 0x81):
 * - bytes 1..2: uint16 LE abs_x (0..32767)
 * - bytes 3..4: uint16 LE abs_y (0..32767)
 * - byte 5: uint8 button bitmask
 * - byte 6: int8 wheel_y
 * - byte 7: int8 wheel_x
 * - byte 8: uint8 flags (bit0 = has_abs, bit1 = has_rel)
 * - bytes 9..10: int16 LE rel_x
 * - bytes 11..12: int16 LE rel_y
 * - remaining bytes: zero
 */
export function encodeMousePacket(input: MousePacketInput): Uint8Array {
  const packet = new Uint8Array(INPUT_PACKET_SIZE)
  const view = new DataView(packet.buffer)

  const hasAbs =
    input.hasAbs ?? (input.absX !== undefined && input.absY !== undefined)
  const hasRel =
    input.hasRel ?? (input.relX !== undefined || input.relY !== undefined)

  view.setUint8(0, PACKET_TYPE_MOUSE)
  view.setUint16(
    1,
    clampInt(input.absX ?? 0, 0, MAX_ABSOLUTE_COORDINATE),
    true,
  )
  view.setUint16(
    3,
    clampInt(input.absY ?? 0, 0, MAX_ABSOLUTE_COORDINATE),
    true,
  )
  view.setUint8(5, clampInt(input.buttons ?? 0, 0, 0xff))
  view.setInt8(6, clampInt(input.wheelY ?? 0, -MAX_WHEEL_TICKS, MAX_WHEEL_TICKS))
  view.setInt8(7, clampInt(input.wheelX ?? 0, -MAX_WHEEL_TICKS, MAX_WHEEL_TICKS))
  view.setUint8(
    8,
    (hasAbs ? MOUSE_FLAG_HAS_ABS : 0) | (hasRel ? MOUSE_FLAG_HAS_REL : 0),
  )
  view.setInt16(9, clampInt(input.relX ?? 0, MIN_INT16, MAX_INT16), true)
  view.setInt16(11, clampInt(input.relY ?? 0, MIN_INT16, MAX_INT16), true)

  return packet
}

/**
 * Normalize a client-space coordinate against an element bounding rect into
 * the 0..32767 absolute range used by mouse packets.
 */
export function normalizeAbsoluteCoordinate(
  clientValue: number,
  rectStart: number,
  rectSize: number,
): number {
  if (rectSize <= 0) {
    return 0
  }
  return clampInt(
    ((clientValue - rectStart) / rectSize) * MAX_ABSOLUTE_COORDINATE,
    0,
    MAX_ABSOLUTE_COORDINATE,
  )
}