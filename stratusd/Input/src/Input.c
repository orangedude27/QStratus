#include <assert.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

#include "Input.h"
#include "gamepad.h"
#include "input-queue.h"
#include "keyboard.h"
#include "mouse.h"
#include "wayland_input.h"

/*
 * The maximum number of simultaneous virtual gamepads
 */
#define MAX_GAMEPADS 8

/*
 * The offsets of each component of an input event packet
 */
enum input_packet {
    INPUT_PKT_DEVICE  = 0,
    INPUT_PKT_BUTTONS = INPUT_PKT_DEVICE  + sizeof(uint8_t),
    INPUT_PKT_AXES    = INPUT_PKT_BUTTONS + sizeof(uint8_t) * GAMEPAD_BUTTON_COUNT,
    INPUT_PKT_LENGTH  = INPUT_PKT_AXES    + sizeof(float) * GAMEPAD_AXIS_COUNT,
};

/*
 * Packet type codes (byte 0 of a 34-byte input packet)
 *
 * Types 0x00..0x07 are gamepad packets (the gamepad index). Keyboard and
 * mouse packets use the high bit set, so cast byte 0 to uint8_t to avoid
 * sign extension turning 0x80/0x81 into negative values.
 */
#define INPUT_PKT_TYPE_GAMEPAD_MIN 0x00
#define INPUT_PKT_TYPE_GAMEPAD_MAX 0x07
#define INPUT_PKT_TYPE_KEYBOARD    0x80
#define INPUT_PKT_TYPE_MOUSE       0x81

/*
 * Whether to log all incoming input messages
 *
 * Set in input_main according to the STRATUSD_INPUT_DEBUG variable.
 */
static bool input_debug = false;

/*
 * Contains data associated with an instance of the Input module
 */
struct input_session {
    char msg_buffer[INPUT_PKT_LENGTH];
    ssize_t msg_buffer_len; // Current number of buffer bytes used
    struct gamepad *gamepads[MAX_GAMEPADS];
    struct keyboard *keyboard;
    struct mouse *mouse;
    struct wayland_input *wl_input;
    bool wl_input_tried;
    struct rbuf *input_queue;
};

static struct wayland_input *get_wayland_input(struct input_session *session) {
    if (!session->wl_input_tried) {
        session->wl_input_tried = true;
        session->wl_input = wayland_input_init();
    }
    return session->wl_input;
}

/*
 * Parse an input event and update the state of the virtual keyboard device
 *
 * Returns 0 on success and -1 on failure.
 */
static int input_recv_keyboard(struct input_session *session,
                               const char *event) {
    // Bytes 1..2: uint16 LE evdev keycode, byte 3: value
    // (0 = release, 1 = press, 2 = repeat)
    uint16_t keycode = (uint8_t)event[1] | ((uint8_t)event[2] << 8);
    uint8_t value = (uint8_t)event[3];

    if (input_debug)
        printf("[Input] keyboard event: keycode=%u value=%u\n", keycode,
               value);

    struct wayland_input *wl = get_wayland_input(session);
    if (wl != NULL) {
        return wayland_input_send_key(wl, keycode, value);
    }

    if (session->keyboard == NULL) {
        if (input_debug)
            printf("[Input] Creating virtual keyboard\n");
        session->keyboard = keyboard_init("stratus-keyboard");
        if (session->keyboard == NULL)
            return -1;
    }

    return keyboard_update(session->keyboard, keycode, value);
}

/*
 * Parse an input event and update the state of the virtual mouse device
 *
 * Returns 0 on success and -1 on failure.
 */
static int input_recv_mouse(struct input_session *session,
                            const char *event) {
    // Bytes 1..2: uint16 LE abs_x, bytes 3..4: uint16 LE abs_y,
    // byte 5: button bitmask, bytes 6..7: int8 wheel_y/wheel_x,
    // byte 8: flags, bytes 9..10: int16 LE rel_x, bytes 11..12: int16 LE rel_y
    uint16_t abs_x = (uint8_t)event[1] | ((uint8_t)event[2] << 8);
    uint16_t abs_y = (uint8_t)event[3] | ((uint8_t)event[4] << 8);
    uint8_t buttons = (uint8_t)event[5];
    int8_t wheel_y = (int8_t)(uint8_t)event[6];
    int8_t wheel_x = (int8_t)(uint8_t)event[7];
    uint8_t flags = (uint8_t)event[8];
    int16_t rel_x = (int16_t)((uint8_t)event[9] | ((uint8_t)event[10] << 8));
    int16_t rel_y = (int16_t)((uint8_t)event[11] | ((uint8_t)event[12] << 8));

    if (input_debug)
        printf("[Input] mouse event: abs=(%u,%u) buttons=%02x wheel=(%d,%d) "
               "flags=%02x rel=(%d,%d)\n", abs_x, abs_y, buttons, wheel_y,
               wheel_x, flags, rel_x, rel_y);

    struct wayland_input *wl = get_wayland_input(session);
    if (wl != NULL) {
        return wayland_input_send_mouse(wl, abs_x, abs_y, buttons, wheel_y,
                                        wheel_x, flags, rel_x, rel_y);
    }

    if (session->mouse == NULL) {
        if (input_debug)
            printf("[Input] Creating virtual mouse\n");
        session->mouse = mouse_init("stratus-mouse");
        if (session->mouse == NULL)
            return -1;
    }

    return mouse_update(session->mouse, abs_x, abs_y, buttons, wheel_y,
                        wheel_x, flags, rel_x, rel_y);
}

/*
 * Parse an input event and update the state of the virtual gamepad device
 *
 * Returns 0 on success and -1 on failure.
 */
static int input_recv_event(struct input_session *session, const char *event) {
    // NOTE: cast to uint8_t so 0x80/0x81 packet types are not sign-extended
    uint8_t idx = (uint8_t)event[INPUT_PKT_DEVICE];

    if (idx == INPUT_PKT_TYPE_KEYBOARD)
        return input_recv_keyboard(session, event);

    if (idx == INPUT_PKT_TYPE_MOUSE)
        return input_recv_mouse(session, event);

    if (idx < INPUT_PKT_TYPE_GAMEPAD_MIN || idx > INPUT_PKT_TYPE_GAMEPAD_MAX) {
        printf("[Input] Warning: unknown input packet type (0x%02x)\n", idx);
        return 0; // Drop event
    }
    struct gamepad_state state = {0};

    if (session->gamepads[idx] == NULL) {
        if (input_debug)
            printf("[Input] Creating new gamepad (#%d)\n", idx);
        session->gamepads[idx] = gamepad_init("stratus");
        if (session->gamepads[idx] == NULL)
            return -1;
    }

    for (int i = 0; i < GAMEPAD_BUTTON_COUNT; i++) {
        state.buttons[i] = event[INPUT_PKT_BUTTONS + i];
    }
    for (int i = 0; i < GAMEPAD_AXIS_COUNT; i++) {
        state.axes[i] = ((float*)(event + INPUT_PKT_AXES))[i]
            * GAMEPAD_AXIS_RANGE;
    }

    if (input_debug) {
        printf("[Input] received message for gamepad #%d: ", idx);
        gamepad_print_state(&state);
        printf("\n");
    }

    return gamepad_update(session->gamepads[idx], &state);
}

/*
 * Handle a raw input message containing (buffers events if necessary)
 *
 * Returns 0 on success and -1 on failure.
 */
static int input_recv_raw(struct input_session *session,
                          struct input_queue_msg *msg) {

    if (msg->length != INPUT_PKT_LENGTH)
        printf("[Input] Received %zd byte input packet\n", msg->length);

    while (true) {
        // Note that Input owns the msg->data and msg->length fields, so we
        // inc/decrement them directly to keep track of what has been parsed.

        if (session->msg_buffer_len == 0 && msg->length >= INPUT_PKT_LENGTH) {
            // Parse event directly from message, no buffering required
            if (input_recv_event(session, msg->data) < 0)
                return -1;
            msg->data += INPUT_PKT_LENGTH;
            msg->length -= INPUT_PKT_LENGTH;
        }

        // Copy next message chunk to buffer
        while (session->msg_buffer_len < INPUT_PKT_LENGTH && msg->length > 0) {
            session->msg_buffer[session->msg_buffer_len++] = msg->data[0];
            msg->data++;
            msg->length--;
        }

        if (session->msg_buffer_len == INPUT_PKT_LENGTH) {
            if (input_debug)
                printf("[INPUT] Handled buffered input event\n");
            // Parse event from full buffer
            if (input_recv_event(session, session->msg_buffer) < 0)
                return -1;
            session->msg_buffer_len = 0;
        }

        if (msg->length == 0)
            return 0;
    }
}

/*
 * Destroy an input session and free its resources
 */
static void input_destroy(struct input_session *session) {
    for (int i = 0; i < MAX_GAMEPADS; i++) {
        if (session->gamepads[i] != NULL)
            gamepad_destroy(session->gamepads[i]);
    }
    keyboard_destroy(session->keyboard);
    mouse_destroy(session->mouse);
    wayland_input_destroy(session->wl_input);
    free(session);
}

/*
 * Run the input module
 *
 * Returns 0 on success and -1 on failure.
 */
int input_main(struct session_args *args) {
    int ret = 0;
    struct input_session *session;

    input_debug = (getenv("STRATUSD_INPUT_DEBUG") != NULL);

    session = calloc(1, sizeof(struct input_session));
    if (session == NULL) {
        perror("[Input] calloc");
        return -1; // No need to jump to end outside of pthread_cleanup_* macro
    }
    session->msg_buffer_len = 0;
    session->keyboard = NULL;
    session->mouse = NULL;
    session->input_queue = args->input_queue;

    pthread_cleanup_push((void (*)(void*))input_destroy, session);

    // Eagerly initialize Wayland virtual pointer/keyboard so Sway's wl_seat
    // advertises pointer + keyboard capabilities before the game connects.
    get_wayland_input(session);

    // Initialize the first gamepad. Subsequent gamepads will be initialized on
    // first use.
    session->gamepads[0] = gamepad_init("stratus");
    if (session->gamepads[0] == NULL) {
        free(session);
        ret = -1;
        goto end;
    }

    while (args->is_active) {
        struct input_queue_msg *msg = rbuf_wait_peak(session->input_queue);
        if (input_recv_raw(session, msg) < 0) {
            ret = -1;
            goto end;
        }
        rbuf_pop(session->input_queue);
    }

    // Wait to be killed by SideCar
    while (1)
        sleep(1);

end:
    pthread_cleanup_pop(1);
    return ret;
}
