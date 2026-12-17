import { useCallback, useEffect, useRef, type RefObject } from "react"

import { lookupEvdevKeycode, BROWSER_RESERVED_CODES } from "../utils/keymap"
import {
  clampInt,
  encodeKeyboardPacket,
  encodeMousePacket,
  normalizeAbsoluteCoordinate,
  MAX_ABSOLUTE_COORDINATE,
  MAX_WHEEL_TICKS,
  MOUSE_BUTTON_EXTRA,
  MOUSE_BUTTON_LEFT,
  MOUSE_BUTTON_MIDDLE,
  MOUSE_BUTTON_RIGHT,
  MOUSE_BUTTON_SIDE,
  KEY_VALUE_KEYDOWN,
  KEY_VALUE_KEYUP,
  KEY_VALUE_REPEAT,
} from "../utils/kbmPackets"

type Options = {
  /** Writes a packet to the shared WebTransport input stream. */
  sendPacket: (packet: Uint8Array) => void | Promise<void>
  /** The video/canvas element the pointer is captured over. */
  targetRef: RefObject<HTMLElement | null>
  /** Whether keyboard + mouse capture is active. */
  enabled: boolean
  /** Whether pointer lock (relative movement) mode is requested. */
  pointerLock: boolean
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  const tag = target.tagName
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  )
}

function pointerButtonToMask(button: number): number {
  switch (button) {
    case 0:
      return MOUSE_BUTTON_LEFT
    case 2:
      return MOUSE_BUTTON_RIGHT
    case 1:
      return MOUSE_BUTTON_MIDDLE
    case 3:
      return MOUSE_BUTTON_SIDE
    case 4:
      return MOUSE_BUTTON_EXTRA
    default:
      return 0
  }
}

function wheelDeltaToTicks(delta: number, deltaMode: number): number {
  // deltaMode 1 = lines, 2 = pages; otherwise pixels.
  let ticks =
    deltaMode === 1 ? delta : deltaMode === 2 ? delta * 3 : delta / 100
  ticks = Math.round(ticks)
  if (ticks === 0 && delta !== 0) {
    ticks = Math.sign(delta)
  }
  return clampInt(ticks, -MAX_WHEEL_TICKS, MAX_WHEEL_TICKS)
}

/**
 * Captures browser keyboard and mouse input over a stream element and emits
 * 34-byte packets (0x80 keyboard / 0x81 mouse) on the shared input stream.
 */
export function useKbmInput({
  sendPacket,
  targetRef,
  enabled,
  pointerLock,
}: Options) {
  const heldKeysRef = useRef(new Set<string>())
  const mouseButtonsRef = useRef(0)
  const lastAbsoluteRef = useRef({ x: 0, y: 0 })
  const pointerLockRef = useRef(pointerLock)

  useEffect(() => {
    pointerLockRef.current = pointerLock
  }, [pointerLock])

  const releaseAllKeys = useCallback(() => {
    heldKeysRef.current.forEach((code) => {
      const keycode = lookupEvdevKeycode(code)
      if (keycode !== undefined) {
        void sendPacket(encodeKeyboardPacket(keycode, KEY_VALUE_KEYUP))
      }
    })
    heldKeysRef.current.clear()
  }, [sendPacket])

  // Keyboard capture.
  useEffect(() => {
    if (!enabled) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) {
        return
      }

      const keycode = lookupEvdevKeycode(event.code)
      if (keycode === undefined) {
        return
      }

      if (!BROWSER_RESERVED_CODES.has(event.code)) {
        event.preventDefault()
      }

      heldKeysRef.current.add(event.code)
      void sendPacket(
        encodeKeyboardPacket(
          keycode,
          event.repeat ? KEY_VALUE_REPEAT : KEY_VALUE_KEYDOWN,
        ),
      )
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      const keycode = lookupEvdevKeycode(event.code)
      if (keycode === undefined) {
        return
      }

      heldKeysRef.current.delete(event.code)
      void sendPacket(encodeKeyboardPacket(keycode, KEY_VALUE_KEYUP))
    }

    const handleWindowBlur = () => {
      releaseAllKeys()
    }

    window.addEventListener("keydown", handleKeyDown)
    window.addEventListener("keyup", handleKeyUp)
    window.addEventListener("blur", handleWindowBlur)

    return () => {
      window.removeEventListener("keydown", handleKeyDown)
      window.removeEventListener("keyup", handleKeyUp)
      window.removeEventListener("blur", handleWindowBlur)
      releaseAllKeys()
    }
  }, [enabled, releaseAllKeys, sendPacket])

  // Mouse capture.
  useEffect(() => {
    if (!enabled) {
      return
    }

    const target = targetRef.current
    if (!target) {
      return
    }

    const isPointerLocked = () =>
      pointerLockRef.current && document.pointerLockElement === target

    const updateAbsoluteFromEvent = (event: {
      clientX: number
      clientY: number
    }) => {
      const rect = target.getBoundingClientRect()
      lastAbsoluteRef.current = {
        x: normalizeAbsoluteCoordinate(event.clientX, rect.left, rect.width),
        y: normalizeAbsoluteCoordinate(event.clientY, rect.top, rect.height),
      }
      return lastAbsoluteRef.current
    }

    const sendMousePacket = (overrides: {
      absX?: number
      absY?: number
      buttons?: number
      wheelX?: number
      wheelY?: number
      relX?: number
      relY?: number
      hasAbs?: boolean
      hasRel?: boolean
    }) => {
      void sendPacket(encodeMousePacket(overrides))
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (isPointerLocked()) {
        sendMousePacket({
          absX: lastAbsoluteRef.current.x,
          absY: lastAbsoluteRef.current.y,
          buttons: mouseButtonsRef.current,
          relX: event.movementX,
          relY: event.movementY,
          hasAbs: true,
          hasRel: true,
        })
        return
      }

      const absolute = updateAbsoluteFromEvent(event)
      sendMousePacket({
        absX: absolute.x,
        absY: absolute.y,
        buttons: mouseButtonsRef.current,
        hasAbs: true,
        hasRel: false,
      })
    }

    const handlePointerDown = (event: PointerEvent) => {
      const mask = pointerButtonToMask(event.button)
      mouseButtonsRef.current |= mask
      event.preventDefault()
      target.focus?.()

      const absolute = updateAbsoluteFromEvent(event)
      sendMousePacket({
        absX: absolute.x,
        absY: absolute.y,
        buttons: mouseButtonsRef.current,
        hasAbs: true,
        hasRel: false,
      })
    }

    const handlePointerUp = (event: PointerEvent) => {
      const mask = pointerButtonToMask(event.button)
      mouseButtonsRef.current &= ~mask

      sendMousePacket({
        absX: lastAbsoluteRef.current.x,
        absY: lastAbsoluteRef.current.y,
        buttons: mouseButtonsRef.current,
        hasAbs: true,
        hasRel: false,
      })
    }

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()

      // Protocol wheel_y is positive for scroll up / zoom in, while DOM
      // deltaY is positive for scroll down.
      sendMousePacket({
        absX: lastAbsoluteRef.current.x,
        absY: lastAbsoluteRef.current.y,
        buttons: mouseButtonsRef.current,
        wheelY: -wheelDeltaToTicks(event.deltaY, event.deltaMode),
        wheelX: wheelDeltaToTicks(event.deltaX, event.deltaMode),
        hasAbs: true,
        hasRel: false,
      })
    }

    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault()
    }

    target.addEventListener("pointermove", handlePointerMove)
    target.addEventListener("pointerdown", handlePointerDown)
    target.addEventListener("wheel", handleWheel, { passive: false })
    target.addEventListener("contextmenu", handleContextMenu)
    // Catch button releases that happen outside the element.
    window.addEventListener("pointerup", handlePointerUp)

    return () => {
      target.removeEventListener("pointermove", handlePointerMove)
      target.removeEventListener("pointerdown", handlePointerDown)
      target.removeEventListener("wheel", handleWheel)
      target.removeEventListener("contextmenu", handleContextMenu)
      window.removeEventListener("pointerup", handlePointerUp)
      mouseButtonsRef.current = 0
    }
  }, [enabled, sendPacket, targetRef])

  return {
    maxAbsoluteCoordinate: MAX_ABSOLUTE_COORDINATE,
  }
}

export default useKbmInput