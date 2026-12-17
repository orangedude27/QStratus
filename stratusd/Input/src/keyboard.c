/*
 * Virtual keyboard device
 *
 * Implements a virtual keyboard device using libevdev, in the same style as
 * the virtual gamepad. See [1] for more information on key handling in Linux.
 *
 * [1]: https://www.kernel.org/doc/html/latest/input/event-codes.html
 */

#include <libevdev/libevdev.h>
#include <libevdev/libevdev-uinput.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "keyboard.h"

/*
 * The first and last evdev keycodes supported by the virtual keyboard
 *
 * KEY_ESC (1) through KEY_MICMUTE (114) are the standard PC keycodes, but we
 * enable everything up to 248 to cover media keys and common extras without
 * pulling in the full KEY_MAX range.
 */
#define KEYBOARD_KEYCODE_MIN 1
#define KEYBOARD_KEYCODE_MAX 248

/*
 * Create a virtual keyboard device
 *
 * Returns the keyboard struct on success and NULL on failure.
 */
struct keyboard *keyboard_init(char *name) {
    struct libevdev *dev;
    struct keyboard *keyboard;

    // Create keyboard struct
    keyboard = malloc(sizeof(struct keyboard));
    if (keyboard == NULL) {
        perror("[Input] malloc");
        return NULL;
    }
    memset(keyboard, 0x00, sizeof(struct keyboard));

    // Initialize libevdev device
    dev = libevdev_new();
    libevdev_set_name(dev, name);

    // Enable EV_KEY for all standard keycodes
    for (int code = KEYBOARD_KEYCODE_MIN; code <= KEYBOARD_KEYCODE_MAX;
         code++) {
        if (libevdev_enable_event_code(dev, EV_KEY, code, NULL) < 0) {
            perror("[Input] libevdev_enable_event_code");
            libevdev_free(dev);
            free(keyboard);
            return NULL;
        }
    }

    // Register keyboard device
    libevdev_uinput_create_from_device(dev, LIBEVDEV_UINPUT_OPEN_MANAGED,
                                       &keyboard->uidev);
    if (keyboard->uidev == NULL) {
        perror("[Input] libevdev_uinput_create_from_device");
        libevdev_free(dev);
        free(keyboard);
        return NULL;
    }

    libevdev_free(dev);

    usleep(10000);  // Wait 10ms for keyboard device to be detected

    return keyboard;
}

/*
 * Send a single key event to the virtual keyboard device
 *
 * Returns 0 on success and -1 on failure.
 */
int keyboard_update(struct keyboard *keyboard, uint16_t keycode,
                    uint8_t value) {

    if (keycode < KEYBOARD_KEYCODE_MIN || keycode > KEYBOARD_KEYCODE_MAX) {
        printf("[Input] Warning: unsupported keyboard keycode (%u)\n",
               keycode);
        return 0; // Drop event
    }
    if (value != KEYBOARD_RELEASE && value != KEYBOARD_PRESS &&
        value != KEYBOARD_REPEAT) {
        printf("[Input] Warning: illegal keyboard value (%u)\n", value);
        return 0; // Drop event
    }

    if (libevdev_uinput_write_event(keyboard->uidev, EV_KEY, keycode,
                                    value) < 0) {
        perror("[Input] libevdev_uinput_write_event");
        return -1;
    }

    if (libevdev_uinput_write_event(keyboard->uidev, EV_SYN, SYN_REPORT,
                                    0) < 0) {
        perror("[Input] libevdev_uinput_write_event");
        return -1;
    }

    return 0;
}

/*
 * Destroy a virtual keyboard device and free its resources
 */
void keyboard_destroy(struct keyboard *keyboard) {
    if (keyboard == NULL)
        return;
    libevdev_uinput_destroy(keyboard->uidev);
    free(keyboard);
}