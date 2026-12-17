/*
 * Wayland virtual pointer & virtual keyboard input injection
 *
 * Injects mouse and keyboard events directly into the headless Sway compositor
 * using zwlr_virtual_pointer_v1 and zwp_virtual_keyboard_v1, avoiding any
 * dependency on libinput/seatd/udev inside Docker containers.
 */

#define _GNU_SOURCE

#include <linux/input-event-codes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>

#include <wayland-client.h>
#include <xkbcommon/xkbcommon.h>

#include "mouse.h"
#include "wayland_input.h"
#include "wlr-virtual-pointer-unstable-v1-client-protocol.h"
#include "virtual-keyboard-unstable-v1-client-protocol.h"

struct wayland_input {
    struct wl_display *display;
    struct wl_registry *registry;
    struct wl_seat *seat;
    struct wl_output *output;
    struct zwlr_virtual_pointer_manager_v1 *pointer_mgr;
    struct zwlr_virtual_pointer_v1 *pointer;
    struct zwp_virtual_keyboard_manager_v1 *keyboard_mgr;
    struct zwp_virtual_keyboard_v1 *keyboard;

    struct xkb_context *xkb_ctx;
    struct xkb_keymap *xkb_keymap;
    struct xkb_state *xkb_state;

    uint8_t buttons;
};

static uint32_t now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint32_t)(ts.tv_sec * 1000u + ts.tv_nsec / 1000000u);
}

static void registry_global(void *data, struct wl_registry *registry,
                            uint32_t name, const char *interface,
                            uint32_t version) {
    struct wayland_input *wl = data;

    if (strcmp(interface, wl_seat_interface.name) == 0 && wl->seat == NULL) {
        wl->seat = wl_registry_bind(registry, name, &wl_seat_interface, 1);
    } else if (strcmp(interface, wl_output_interface.name) == 0 && wl->output == NULL) {
        wl->output = wl_registry_bind(registry, name, &wl_output_interface, 1);
    } else if (strcmp(interface, zwlr_virtual_pointer_manager_v1_interface.name) == 0 &&
               wl->pointer_mgr == NULL) {
        uint32_t v = version < 2 ? version : 2;
        wl->pointer_mgr = wl_registry_bind(
            registry, name, &zwlr_virtual_pointer_manager_v1_interface, v);
    } else if (strcmp(interface, zwp_virtual_keyboard_manager_v1_interface.name) == 0 &&
               wl->keyboard_mgr == NULL) {
        wl->keyboard_mgr = wl_registry_bind(
            registry, name, &zwp_virtual_keyboard_manager_v1_interface, 1);
    }
}

static void registry_global_remove(void *data, struct wl_registry *registry,
                                   uint32_t name) {
    (void)data;
    (void)registry;
    (void)name;
}

static const struct wl_registry_listener registry_listener = {
    .global = registry_global,
    .global_remove = registry_global_remove,
};

static int upload_xkb_keymap(struct wayland_input *wl) {
    wl->xkb_ctx = xkb_context_new(XKB_CONTEXT_NO_FLAGS);
    if (!wl->xkb_ctx)
        return -1;

    struct xkb_rule_names names = {
        .rules = "evdev",
        .model = "pc105",
        .layout = "us",
        .variant = "",
        .options = "",
    };
    wl->xkb_keymap = xkb_keymap_new_from_names(
        wl->xkb_ctx, &names, XKB_KEYMAP_COMPILE_NO_FLAGS);
    if (!wl->xkb_keymap)
        return -1;

    wl->xkb_state = xkb_state_new(wl->xkb_keymap);
    if (!wl->xkb_state)
        return -1;

    char *keymap_str = xkb_keymap_get_as_string(
        wl->xkb_keymap, XKB_KEYMAP_FORMAT_TEXT_V1);
    if (!keymap_str)
        return -1;

    size_t size = strlen(keymap_str) + 1;
    int fd = memfd_create("stratus-keymap", MFD_CLOEXEC);
    if (fd < 0) {
        free(keymap_str);
        return -1;
    }

    ssize_t written = write(fd, keymap_str, size);
    free(keymap_str);
    if (written != (ssize_t)size) {
        close(fd);
        return -1;
    }

    zwp_virtual_keyboard_v1_keymap(
        wl->keyboard, WL_KEYBOARD_KEYMAP_FORMAT_XKB_V1, fd, (uint32_t)size);
    close(fd);
    return 0;
}

struct wayland_input *wayland_input_init(void) {
    struct wayland_input *wl = calloc(1, sizeof(*wl));
    if (!wl)
        return NULL;

    wl->display = wl_display_connect(NULL);
    if (!wl->display) {
        fprintf(stderr, "[Input] Wayland display not available for virtual input\n");
        free(wl);
        return NULL;
    }

    wl->registry = wl_display_get_registry(wl->display);
    wl_registry_add_listener(wl->registry, &registry_listener, wl);
    wl_display_roundtrip(wl->display);

    if (!wl->pointer_mgr && !wl->keyboard_mgr) {
        fprintf(stderr, "[Input] Compositor lacks virtual pointer/keyboard protocols\n");
        wayland_input_destroy(wl);
        return NULL;
    }

    if (wl->pointer_mgr) {
        if (wl->output) {
            wl->pointer = zwlr_virtual_pointer_manager_v1_create_virtual_pointer_with_output(
                wl->pointer_mgr, wl->seat, wl->output);
        } else {
            wl->pointer = zwlr_virtual_pointer_manager_v1_create_virtual_pointer(
                wl->pointer_mgr, wl->seat);
        }
    }

    if (wl->keyboard_mgr && wl->seat) {
        wl->keyboard = zwp_virtual_keyboard_manager_v1_create_virtual_keyboard(
            wl->keyboard_mgr, wl->seat);
        if (wl->keyboard && upload_xkb_keymap(wl) < 0) {
            fprintf(stderr, "[Input] Failed to upload XKB keymap to virtual keyboard\n");
            zwp_virtual_keyboard_v1_destroy(wl->keyboard);
            wl->keyboard = NULL;
        }
    }

    wl_display_roundtrip(wl->display);
    fprintf(stderr, "[Input] Wayland virtual input ready (pointer=%s, keyboard=%s)\n",
            wl->pointer ? "yes" : "no", wl->keyboard ? "yes" : "no");
    return wl;
}

int wayland_input_send_key(struct wayland_input *wl, uint16_t keycode,
                           uint8_t value) {
    if (!wl || !wl->keyboard)
        return -1;

    // Wayland key states: 0 = released, 1 = pressed (ignore repeats; compositor handles repeat)
    if (value == 2)
        return 0;

    uint32_t wl_state = value ? WL_KEYBOARD_KEY_STATE_PRESSED
                              : WL_KEYBOARD_KEY_STATE_RELEASED;
    zwp_virtual_keyboard_v1_key(wl->keyboard, now_ms(), keycode, wl_state);

    if (wl->xkb_state) {
        // XKB keycodes are evdev keycode + 8
        enum xkb_key_direction dir = value ? XKB_KEY_DOWN : XKB_KEY_UP;
        xkb_state_update_key(wl->xkb_state, keycode + 8, dir);

        uint32_t depressed = xkb_state_serialize_mods(
            wl->xkb_state, XKB_STATE_MODS_DEPRESSED);
        uint32_t latched = xkb_state_serialize_mods(
            wl->xkb_state, XKB_STATE_MODS_LATCHED);
        uint32_t locked = xkb_state_serialize_mods(
            wl->xkb_state, XKB_STATE_MODS_LOCKED);
        uint32_t group = xkb_state_serialize_layout(
            wl->xkb_state, XKB_STATE_LAYOUT_EFFECTIVE);

        zwp_virtual_keyboard_v1_modifiers(
            wl->keyboard, depressed, latched, locked, group);
    }

    wl_display_flush(wl->display);
    return 0;
}

static const struct {
    uint8_t bitmask;
    uint32_t code;
} wl_mouse_buttons[] = {
    { MOUSE_BTN_LEFT,   BTN_LEFT   },
    { MOUSE_BTN_RIGHT,  BTN_RIGHT  },
    { MOUSE_BTN_MIDDLE, BTN_MIDDLE },
    { MOUSE_BTN_SIDE,   BTN_SIDE   },
    { MOUSE_BTN_EXTRA,  BTN_EXTRA  },
};

int wayland_input_send_mouse(struct wayland_input *wl, uint16_t abs_x,
                             uint16_t abs_y, uint8_t buttons, int8_t wheel_y,
                             int8_t wheel_x, uint8_t flags, int16_t rel_x,
                             int16_t rel_y) {
    if (!wl || !wl->pointer)
        return -1;

    uint32_t t = now_ms();
    bool sent = false;

    if (flags & MOUSE_FLAG_HAS_ABS) {
        if (abs_x > MOUSE_ABS_MAX)
            abs_x = MOUSE_ABS_MAX;
        if (abs_y > MOUSE_ABS_MAX)
            abs_y = MOUSE_ABS_MAX;
        zwlr_virtual_pointer_v1_motion_absolute(
            wl->pointer, t, abs_x, abs_y, MOUSE_ABS_MAX, MOUSE_ABS_MAX);
        sent = true;
    }

    if ((flags & MOUSE_FLAG_HAS_REL) && (rel_x != 0 || rel_y != 0)) {
        zwlr_virtual_pointer_v1_motion(
            wl->pointer, t, wl_fixed_from_int(rel_x), wl_fixed_from_int(rel_y));
        sent = true;
    }

    if (buttons != wl->buttons) {
        for (size_t i = 0; i < sizeof(wl_mouse_buttons) / sizeof(wl_mouse_buttons[0]); i++) {
            bool was = (wl->buttons & wl_mouse_buttons[i].bitmask) != 0;
            bool now = (buttons & wl_mouse_buttons[i].bitmask) != 0;
            if (was != now) {
                zwlr_virtual_pointer_v1_button(
                    wl->pointer, t, wl_mouse_buttons[i].code,
                    now ? WL_POINTER_BUTTON_STATE_PRESSED
                        : WL_POINTER_BUTTON_STATE_RELEASED);
                sent = true;
            }
        }
        wl->buttons = buttons;
    }

    if (wheel_y != 0) {
        // Wayland vertical scroll: positive is down, negative is up.
        // Our wire protocol: positive wheel_y is scroll up (zoom in).
        int32_t discrete = -(int32_t)wheel_y;
        zwlr_virtual_pointer_v1_axis_source(
            wl->pointer, WL_POINTER_AXIS_SOURCE_WHEEL);
        zwlr_virtual_pointer_v1_axis_discrete(
            wl->pointer, t, WL_POINTER_AXIS_VERTICAL_SCROLL,
            wl_fixed_from_int(discrete * 15), discrete);
        sent = true;
    }

    if (wheel_x != 0) {
        int32_t discrete = (int32_t)wheel_x;
        zwlr_virtual_pointer_v1_axis_source(
            wl->pointer, WL_POINTER_AXIS_SOURCE_WHEEL);
        zwlr_virtual_pointer_v1_axis_discrete(
            wl->pointer, t, WL_POINTER_AXIS_HORIZONTAL_SCROLL,
            wl_fixed_from_int(discrete * 15), discrete);
        sent = true;
    }

    if (sent) {
        zwlr_virtual_pointer_v1_frame(wl->pointer);
        wl_display_flush(wl->display);
    }

    return 0;
}

void wayland_input_destroy(struct wayland_input *wl) {
    if (!wl)
        return;

    if (wl->pointer)
        zwlr_virtual_pointer_v1_destroy(wl->pointer);
    if (wl->pointer_mgr)
        zwlr_virtual_pointer_manager_v1_destroy(wl->pointer_mgr);
    if (wl->keyboard)
        zwp_virtual_keyboard_v1_destroy(wl->keyboard);
    if (wl->keyboard_mgr)
        zwp_virtual_keyboard_manager_v1_destroy(wl->keyboard_mgr);
    if (wl->output)
        wl_output_destroy(wl->output);
    if (wl->seat)
        wl_seat_destroy(wl->seat);
    if (wl->registry)
        wl_registry_destroy(wl->registry);
    if (wl->display)
        wl_display_disconnect(wl->display);

    if (wl->xkb_state)
        xkb_state_unref(wl->xkb_state);
    if (wl->xkb_keymap)
        xkb_keymap_unref(wl->xkb_keymap);
    if (wl->xkb_ctx)
        xkb_context_unref(wl->xkb_ctx);

    free(wl);
}
