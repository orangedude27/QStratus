/*
 * Virtual mouse device
 *
 * Implements a virtual mouse (pointer) device using libevdev, in the same
 * style as the virtual gamepad. Absolute coordinates are mapped to a 0..32767
 * range so that Sway/libinput can scale them to the output resolution.
 */

#include <libevdev/libevdev.h>
#include <libevdev/libevdev-uinput.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "mouse.h"

/*
 * Linux input event codes for mouse buttons
 */
static const struct {
    uint8_t bitmask;
    unsigned int code;
} mouse_button_codes[] = {
    { MOUSE_BTN_LEFT,   BTN_LEFT   },
    { MOUSE_BTN_RIGHT,  BTN_RIGHT  },
    { MOUSE_BTN_MIDDLE, BTN_MIDDLE },
    { MOUSE_BTN_SIDE,   BTN_SIDE   },
    { MOUSE_BTN_EXTRA,  BTN_EXTRA  },
};

#define MOUSE_BUTTON_COUNT \
    (sizeof(mouse_button_codes) / sizeof(mouse_button_codes[0]))

/*
 * Configuration for the absolute coordinate axes (ABS_X, ABS_Y)
 */
static const struct input_absinfo mouse_absinfo = {
    0,                  // value
    0,                  // minimum
    MOUSE_ABS_MAX,      // maximum
    0,                  // fuzz
    0,                  // flat
    1,                  // resolution
};

/*
 * Create a virtual mouse device
 *
 * Returns the mouse struct on success and NULL on failure.
 */
struct mouse *mouse_init(char *name) {
    struct libevdev *dev;
    struct mouse *mouse;

    // Create mouse struct
    mouse = malloc(sizeof(struct mouse));
    if (mouse == NULL) {
        perror("[Input] malloc");
        return NULL;
    }
    memset(mouse, 0x00, sizeof(struct mouse));

    // Initialize libevdev device
    dev = libevdev_new();
    libevdev_set_name(dev, name);

    // Declare this device as a direct/pointer input device
    if (libevdev_enable_property(dev, INPUT_PROP_POINTER) < 0) {
        perror("[Input] libevdev_enable_property");
        libevdev_free(dev);
        free(mouse);
        return NULL;
    }

    // Enable mouse buttons
    for (size_t i = 0; i < MOUSE_BUTTON_COUNT; i++) {
        if (libevdev_enable_event_code(dev, EV_KEY,
                                       mouse_button_codes[i].code,
                                       NULL) < 0) {
            perror("[Input] libevdev_enable_event_code");
            libevdev_free(dev);
            free(mouse);
            return NULL;
        }
    }

    // Enable absolute coordinate axes
    if (libevdev_enable_event_code(dev, EV_ABS, ABS_X, &mouse_absinfo) < 0 ||
        libevdev_enable_event_code(dev, EV_ABS, ABS_Y, &mouse_absinfo) < 0) {
        perror("[Input] libevdev_enable_event_code");
        libevdev_free(dev);
        free(mouse);
        return NULL;
    }

    // Enable relative movement and scroll axes
    const unsigned int rel_codes[] = {
        REL_X, REL_Y, REL_WHEEL, REL_HWHEEL,
    };
    for (size_t i = 0; i < sizeof(rel_codes) / sizeof(rel_codes[0]); i++) {
        if (libevdev_enable_event_code(dev, EV_REL, rel_codes[i], NULL) < 0) {
            perror("[Input] libevdev_enable_event_code");
            libevdev_free(dev);
            free(mouse);
            return NULL;
        }
    }

    // Register mouse device
    libevdev_uinput_create_from_device(dev, LIBEVDEV_UINPUT_OPEN_MANAGED,
                                       &mouse->uidev);
    if (mouse->uidev == NULL) {
        perror("[Input] libevdev_uinput_create_from_device");
        libevdev_free(dev);
        free(mouse);
        return NULL;
    }

    libevdev_free(dev);

    usleep(10000);  // Wait 10ms for mouse device to be detected

    return mouse;
}

/*
 * Send a mouse event to the virtual mouse device
 *
 * Only changed button events are emitted, and a final EV_SYN/SYN_REPORT is
 * sent when any event is written.
 *
 * Returns 0 on success and -1 on failure.
 */
int mouse_update(struct mouse *mouse, uint16_t abs_x, uint16_t abs_y,
                 uint8_t buttons, int8_t wheel_y, int8_t wheel_x,
                 uint8_t flags, int16_t rel_x, int16_t rel_y) {

    bool changed = false;
    int err = 0;

    // Absolute pointer position
    if (flags & MOUSE_FLAG_HAS_ABS) {
        if (abs_x > MOUSE_ABS_MAX)
            abs_x = MOUSE_ABS_MAX;
        if (abs_y > MOUSE_ABS_MAX)
            abs_y = MOUSE_ABS_MAX;
        changed = true;
        err += libevdev_uinput_write_event(mouse->uidev, EV_ABS, ABS_X,
                                           abs_x);
        err += libevdev_uinput_write_event(mouse->uidev, EV_ABS, ABS_Y,
                                           abs_y);
    }

    // Relative pointer movement
    if ((flags & MOUSE_FLAG_HAS_REL) && (rel_x != 0 || rel_y != 0)) {
        changed = true;
        err += libevdev_uinput_write_event(mouse->uidev, EV_REL, REL_X,
                                           rel_x);
        err += libevdev_uinput_write_event(mouse->uidev, EV_REL, REL_Y,
                                           rel_y);
    }

    // Button state changes
    if (buttons != mouse->buttons) {
        for (size_t i = 0; i < MOUSE_BUTTON_COUNT; i++) {
            bool was = (mouse->buttons & mouse_button_codes[i].bitmask) != 0;
            bool now = (buttons & mouse_button_codes[i].bitmask) != 0;
            if (was != now) {
                changed = true;
                err += libevdev_uinput_write_event(mouse->uidev, EV_KEY,
                                                   mouse_button_codes[i].code,
                                                   now ? 1 : 0);
            }
        }
        mouse->buttons = buttons;
    }

    // Scroll wheel deltas
    if (wheel_y != 0) {
        changed = true;
        err += libevdev_uinput_write_event(mouse->uidev, EV_REL, REL_WHEEL,
                                           wheel_y);
    }
    if (wheel_x != 0) {
        changed = true;
        err += libevdev_uinput_write_event(mouse->uidev, EV_REL, REL_HWHEEL,
                                           wheel_x);
    }

    if (changed)
        err += libevdev_uinput_write_event(mouse->uidev, EV_SYN, SYN_REPORT,
                                           0);

    if (err != 0) {
        perror("[Input] libevdev_uinput_write_event");
        return -1;
    }

    return 0;
}

/*
 * Destroy a virtual mouse device and free its resources
 */
void mouse_destroy(struct mouse *mouse) {
    if (mouse == NULL)
        return;
    libevdev_uinput_destroy(mouse->uidev);
    free(mouse);
}