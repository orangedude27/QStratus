#include "Encode.h"
#include "EncodePrivate.h"
#include "EncodeUtils.h"

int encode_video_frame(encoder_context *state, const uint8_t *argb_buffer, int stride, int buf_type);

void cleanup_encoder(encoder_context *state) {
    if (!state) return;
    if (state->pkt) av_packet_free(&state->pkt);
    if (state->shm_sws_ctx) sws_freeContext(state->shm_sws_ctx);
    if (state->dma_sws_ctx) sws_freeContext(state->dma_sws_ctx);
    if (state->yuv_frame) {
        if (state->yuv_frame->data[0]) av_freep(&state->yuv_frame->data[0]);
        av_frame_free(&state->yuv_frame);
    }
    if (state->codec_ctx) avcodec_free_context(&state->codec_ctx);
    free(state->dma_pixel_buf);
    free(state);
}

encoder_context* encoder_startup(struct session_args *args) {
    encoder_context *state = calloc(1, sizeof(encoder_context));
    if (!state) {
        fprintf(stderr, "Failed to allocate encoder context\n");
        return NULL;
    }

    state->debug = (getenv("STRATUSD_ENCODE_DEBUG") != NULL);
    if (!state->debug)
        av_log_set_level(AV_LOG_FATAL);

    state->width = args->width;
    state->height = args->height;
    for (int i = 0; i < FRAME_STATUS_COUNT; i++)
        state->frame_count[i] = 0;
    state->input_queue = args->video_encode_queue;
    state->output_queue = args->video_transport_queue;
    rbuf_set_free(state->output_queue, &encode_free_frame);

    const AVCodec *codec = avcodec_find_encoder(AV_CODEC_ID_H264);
    if (!codec) {
        fprintf(stderr, "H.264 codec not found\n");
        free(state);
        return NULL;
    }

    state->codec_ctx = avcodec_alloc_context3(codec);
    if (!state->codec_ctx) {
        fprintf(stderr, "Could not allocate codec context\n");
        free(state);
        return NULL;
    }

    // Configure encoder (default 60 fps / 12 Mbps, overridable via env)
    int target_fps = 60;
    const char *fps_env = getenv("STRATUSD_FPS");
    if (fps_env && atoi(fps_env) > 0)
        target_fps = atoi(fps_env);

    int64_t target_bitrate = 12000000;
    const char *br_env = getenv("STRATUSD_BITRATE");
    if (br_env && atoll(br_env) > 0)
        target_bitrate = atoll(br_env);

    state->codec_ctx->bit_rate = target_bitrate;
    state->codec_ctx->rc_max_rate = target_bitrate;
    state->codec_ctx->rc_buffer_size = (int)(target_bitrate / 2);
    state->codec_ctx->width = state->width;
    state->codec_ctx->height = state->height;
    state->codec_ctx->time_base = (AVRational){1, target_fps};
    state->codec_ctx->framerate = (AVRational){target_fps, 1};
    state->codec_ctx->gop_size = target_fps * 2;
    state->codec_ctx->max_b_frames = 0;
    state->codec_ctx->pix_fmt = AV_PIX_FMT_YUV420P;

    // Keep slice threads bounded to one NUMA node (e.g. 8 on 72-core dual-socket Xeon)
    // to avoid cross-socket sync jitter with tune=zerolatency.
    int encode_threads = 8;
    const char *thr_env = getenv("STRATUSD_ENCODE_THREADS");
    if (thr_env && atoi(thr_env) > 0)
        encode_threads = atoi(thr_env);
    state->codec_ctx->thread_count = encode_threads;
    state->codec_ctx->thread_type = FF_THREAD_SLICE;

    // H.264 specific options (capped CRF prevents 1-2 MB keyframe bursts over QUIC)
    av_opt_set(state->codec_ctx->priv_data, "preset", "ultrafast", 0);
    av_opt_set(state->codec_ctx->priv_data, "tune", "zerolatency", 0);
    av_opt_set(state->codec_ctx->priv_data, "crf", "22", 0);


    if (avcodec_open2(state->codec_ctx, codec, NULL) < 0) {
        fprintf(stderr, "Could not open codec\n");
        cleanup_encoder(state);
        return NULL;
    }

    // Allocate YUV frame
    state->yuv_frame = av_frame_alloc();
    if (!state->yuv_frame) {
        fprintf(stderr, "Could not allocate YUV frame\n");
        cleanup_encoder(state);
        return NULL;
    }
    state->yuv_frame->format = state->codec_ctx->pix_fmt;
    state->yuv_frame->width = args->width;
    state->yuv_frame->height = state->height;
    if (av_image_alloc(state->yuv_frame->data, state->yuv_frame->linesize,
                       state->width, state->height, state->codec_ctx->pix_fmt,
                       32) < 0) {
        fprintf(stderr, "Could not allocate YUV frame buffer\n");
        cleanup_encoder(state);
        return NULL;
    }

    // Initialize shm swscale context
    state->shm_sws_ctx = sws_getContext(state->width, state->height,
                                        AV_PIX_FMT_BGR0, state->width,
                                        state->height, AV_PIX_FMT_YUV420P,
                                        SWS_FAST_BILINEAR, NULL, NULL, NULL);
    if (!state->shm_sws_ctx) {
        fprintf(stderr, "Could not initialize shm swscale context\n");
        cleanup_encoder(state);
        return NULL;
    }

    state->dma_sws_ctx = sws_getContext(state->width, state->height,
                                        AV_PIX_FMT_RGBA, state->width,
                                        state->height, AV_PIX_FMT_YUV420P,
                                        SWS_FAST_BILINEAR, NULL, NULL, NULL);
    if (!state->dma_sws_ctx) {
        fprintf(stderr, "Could not initialize swscale context\n");
        cleanup_encoder(state);
        return NULL;
    }

    // Allocate packet
    state->pkt = av_packet_alloc();
    if (!state->pkt) {
        fprintf(stderr, "Could not allocate packet\n");
        cleanup_encoder(state);
        return NULL;
    }

    state->egl_ctx = egl_capture_init();
    if (state->egl_ctx == NULL) {
        cleanup_encoder(state);
        return NULL;
    }

    printf("[Encode] Encoder initialized: %dx%d\n", state->width, state->height);
    return state;
}

int dma_encode_video_frame(
        encoder_context *state,
        struct dma_buffer *dma_buf,
        int stride) {

    size_t pixel_size = (size_t)dma_buf->width * (size_t)dma_buf->height * 4; // RGBA specific
    if (pixel_size > state->dma_pixel_buf_size) {
        uint8_t *grown = realloc(state->dma_pixel_buf, pixel_size);
        if (grown == NULL) {
            fprintf(stderr, "Failed to allocate pixel buffer\n");
            return -1;
        }
        state->dma_pixel_buf = grown;
        state->dma_pixel_buf_size = pixel_size;
    }

    if (egl_capture_dmabuf_frame(state->egl_ctx, dma_buf, state->dma_pixel_buf) < 0){
        fprintf(stderr, "Error during egl capture!\n");
        return -1;
    }

    return encode_video_frame(state, state->dma_pixel_buf, stride, 1);
}

/* buf_type is the type of buffer that backs the underlying wl_buffer capturing the frame
 * 0 -> shm
 * 1 -> dma
 */
int encode_video_frame(encoder_context *state, const uint8_t *argb_buffer,
                       int stride, int buf_type) {
    int ret;

    if (!state || !argb_buffer) {
        return -1;
    }

    struct SwsContext *sws_ctx = NULL;

    switch (buf_type) {
        case 0:
            sws_ctx = state->shm_sws_ctx;
            break;
        case 1:
            sws_ctx = state->dma_sws_ctx;
            break;
        default:
            fprintf(stderr, "Unknown buf_type: %d\n", buf_type);
            return -1;
    }

    // Convert ARGB to YUV420P
    sws_scale(sws_ctx,
              (const uint8_t * const*)&argb_buffer,
              &stride,
              0, state->height,
              state->yuv_frame->data,
              state->yuv_frame->linesize);

    state->yuv_frame->pts = state->frame_count[FRAME_ENCODED];

    ret = avcodec_send_and_receive(state, 0);

    state->frame_count[FRAME_ENCODED]++;
    return ret;
}


void encoder_teardown(encoder_context *state) {
    assert(state != NULL);

    // Flush encoder (send NULL frame)
    avcodec_send_and_receive(state, 1);

    // Note that the number of frames dropped by rbuf_wait_peak_latest() is not
    // included in these counts. To determine this number, compare the total
    // printed here with the total reported by the Capture module.
    printf("[Encode] Encoded %d frames, dropped %d frames before client "
            "connected, dropped %d frames due to full Transport buffer\n",
            state->frame_count[FRAME_ENCODED],
            state->frame_count[FRAME_DROPPED_PRE_CONNECT],
            state->frame_count[FRAME_DROPPED_BUF_FULL]);
    fflush(stdout);

    // Cleanup
    av_packet_free(&state->pkt);
    sws_freeContext(state->shm_sws_ctx);
    sws_freeContext(state->dma_sws_ctx);
    av_freep(&state->yuv_frame->data[0]);
    av_frame_free(&state->yuv_frame);
    avcodec_free_context(&state->codec_ctx);
    free(state->dma_pixel_buf);

    egl_capture_destroy(state->egl_ctx);

    free(state);
}

/*
 * Run the Encode module
 *
 * Returns 0 on success and -1 on failure.
 */
int encode_main(struct session_args *args) {
    int ret = 0;

    encoder_context *ctx = encoder_startup(args);
    if (ctx == NULL) {
        return -1; // No need to jump to end outside of pthread_cleanup_* macro
    }

    pthread_cleanup_push((void (*)(void*))encoder_teardown, ctx);

    while (args->is_active) {
        struct video_encode_queue_frame *frame = rbuf_wait_peak_latest(ctx->input_queue);
        if (rbuf_free_capacity(ctx->output_queue) == 0) {
            if (ctx->debug)
                fprintf(stderr, "[Encode] Warning: dropping frame because Transport queue is full\n");
            ctx->frame_count[FRAME_DROPPED_BUF_FULL]++;
        } else if (!args->client_connected) {
            ctx->frame_count[FRAME_DROPPED_PRE_CONNECT]++;
        } else {
            if (frame->shm_data != NULL) {
                if (encode_video_frame(ctx, frame->shm_data, frame->stride, 0) != 0) {
                    ret = -1;
                    goto end;
                }
            } else if (frame->dma_data != NULL) {
                if (dma_encode_video_frame(ctx, frame->dma_data, frame->stride) != 0) {
                    ret = -1;
                    goto end;
                }
            }
        }
        rbuf_pop(ctx->input_queue);
    }

    // Wait to be killed by SideCar
    while (1)
        sleep(1);

end:
    pthread_cleanup_pop(1);
    return ret;
}
