#ifndef WAYLAND_INPUT_H
#define WAYLAND_INPUT_H

#include <stdint.h>

struct wayland_input;

/*
 * Connect to the Wayland compositor (Sway) and create virtual pointer and
 * virtual keyboard devices via zwlr_virtual_pointer_manager_v1 and
 * zwp_virtual_keyboard_manager_v1.
 *
 * Returns NULL if the Wayland display or virtual input protocols are
 * unavailable.
 */
struct wayland_input *wayland_input_init(void);

/*
 * Send a keyboard event (evdev keycode, value: 0=release, 1=press, 2=repeat).
 */
int wayland_input_send_key(struct wayland_input *wl, uint16_t keycode,
                           uint8_t value);

/*
 * Send a mouse event matching the 0x81 wire packet fields.
 */
int wayland_input_send_mouse(struct wayland_input *wl, uint16_t abs_x,
                             uint16_t abs_y, uint8_t buttons, int8_t wheel_y,
                             int8_t wheel_x, uint8_t flags, int16_t rel_x,
                             int16_t rel_y);

/*
 * Destroy virtual devices and disconnect from the Wayland display.
 */
void wayland_input_destroy(struct wayland_input *wl);

#endif // WAYLAND_INPUT_H
