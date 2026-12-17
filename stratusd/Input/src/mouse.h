#ifndef INPUT_MOUSE_H
#define INPUT_MOUSE_H

#include <libevdev/libevdev-uinput.h>
#include <stdbool.h>
#include <stdint.h>

/*
 * Bit values for the byte 5 button bitmask of the 0x81 mouse input packet
 */
enum mouse_buttons {
    MOUSE_BTN_LEFT   = 1 << 0,
    MOUSE_BTN_RIGHT  = 1 << 1,
    MOUSE_BTN_MIDDLE = 1 << 2,
    MOUSE_BTN_SIDE   = 1 << 3,
    MOUSE_BTN_EXTRA  = 1 << 4,
};

/*
 * Bit values for the byte 8 flags of the 0x81 mouse input packet
 */
enum mouse_flags {
    MOUSE_FLAG_HAS_ABS = 1 << 0,
    MOUSE_FLAG_HAS_REL = 1 << 1,
};

/*
 * The maximum value of the absolute coordinate axes (ABS_X, ABS_Y)
 */
#define MOUSE_ABS_MAX 32767

/*
 * Contains data for a virtual mouse device
 */
struct mouse {
    struct libevdev_uinput *uidev;
    uint8_t buttons; // Previous button bitmask, for change tracking
};

struct mouse *mouse_init(char *name);

/*
 * Send a mouse event to the virtual mouse device
 *
 * Absolute coordinates are only sent if the HAS_ABS flag is set, and
 * relative movement only if the HAS_REL flag is set. Button events are
 * derived by diffing the button bitmask against the previous state, and
 * scroll deltas are sent when non-zero.
 *
 * Returns 0 on success and -1 on failure.
 */
int mouse_update(struct mouse *mouse, uint16_t abs_x, uint16_t abs_y,
                 uint8_t buttons, int8_t wheel_y, int8_t wheel_x,
                 uint8_t flags, int16_t rel_x, int16_t rel_y);

void mouse_destroy(struct mouse *mouse);

#endif