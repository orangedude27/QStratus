#ifndef INPUT_KEYBOARD_H
#define INPUT_KEYBOARD_H

#include <libevdev/libevdev-uinput.h>
#include <stdbool.h>
#include <stdint.h>

/*
 * Keyboard event values
 *
 * Matches the byte 3 values of the 0x80 keyboard input packet protocol.
 */
enum keyboard_value {
    KEYBOARD_RELEASE = 0,
    KEYBOARD_PRESS   = 1,
    KEYBOARD_REPEAT  = 2,
};

/*
 * Contains data for a virtual keyboard device
 */
struct keyboard {
    struct libevdev_uinput *uidev;
};

struct keyboard *keyboard_init(char *name);

/*
 * Send a single key event to the virtual keyboard device
 *
 * keycode is a Linux evdev keycode (KEY_ESC = 1, ... KEY_MICMUTE = 114, ...
 * KEY_MAX subset) and value is one of the keyboard_value enumerators.
 *
 * Returns 0 on success and -1 on failure.
 */
int keyboard_update(struct keyboard *keyboard, uint16_t keycode,
                    uint8_t value);

void keyboard_destroy(struct keyboard *keyboard);

#endif