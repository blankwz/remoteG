#import <CoreAudio/CoreAudio.h>
#import <CoreMedia/CoreMedia.h>
#import <Foundation/Foundation.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <dispatch/dispatch.h>
#include <stdint.h>
#include <stdlib.h>

typedef void (*rd_sck_audio_cb)(
    const int16_t *pcm,
    uint32_t sample_count,
    uint32_t sample_rate,
    uint32_t channels,
    void *ctx
);

static inline int16_t clamp_f32_to_i16(float v) {
    if (v > 1.0f) v = 1.0f;
    else if (v < -1.0f) v = -1.0f;
    return (int16_t)(v * 32767.0f);
}

API_AVAILABLE(macos(13.0))
@interface RDSckAudioCapturer : NSObject <SCStreamOutput, SCStreamDelegate>
@property (nonatomic, strong) SCStream *stream;
@property (nonatomic, strong) dispatch_queue_t sampleQueue;
@property (nonatomic, assign) rd_sck_audio_cb callback;
@property (nonatomic, assign) void *userCtx;
@property (atomic, assign) BOOL active;
@end

@implementation RDSckAudioCapturer

- (void)stream:(SCStream *)stream
    didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
                   ofType:(SCStreamOutputType)type {
    (void)stream;
    if (type != SCStreamOutputTypeAudio || !self.active) {
        return;
    }
    if (!CMSampleBufferDataIsReady(sampleBuffer)) {
        return;
    }

    rd_sck_audio_cb cb = self.callback;
    void *ctx = self.userCtx;
    if (cb == NULL) {
        return;
    }

    CMFormatDescriptionRef fmtDesc = CMSampleBufferGetFormatDescription(sampleBuffer);
    const AudioStreamBasicDescription *asbd =
        fmtDesc ? CMAudioFormatDescriptionGetStreamBasicDescription(fmtDesc) : NULL;
    if (asbd == NULL || asbd->mChannelsPerFrame == 0) {
        return;
    }

    uint32_t sampleRate = (uint32_t)(asbd->mSampleRate > 0 ? asbd->mSampleRate : 48000.0);
    uint32_t srcCh = (uint32_t)asbd->mChannelsPerFrame;
    uint32_t dstCh = srcCh >= 2 ? 2 : 1;
    CMItemCount frameCount = CMSampleBufferGetNumSamples(sampleBuffer);
    if (frameCount <= 0 || frameCount > 65536) {
        return;
    }

    CMBlockBufferRef blockBuffer = NULL;
    size_t bufferListSizeNeeded = 0;
    OSStatus szStatus = CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer(
        sampleBuffer,
        &bufferListSizeNeeded,
        NULL,
        0,
        NULL,
        NULL,
        kCMSampleBufferFlag_AudioBufferList_Assure16ByteAlignment,
        &blockBuffer
    );
    if (szStatus != noErr && szStatus != kCMSampleBufferError_ArrayTooSmall) {
        if (blockBuffer) CFRelease(blockBuffer);
        return;
    }
    if (blockBuffer) {
        CFRelease(blockBuffer);
        blockBuffer = NULL;
    }
    if (bufferListSizeNeeded < sizeof(AudioBufferList)) {
        bufferListSizeNeeded = sizeof(AudioBufferList);
    }

    AudioBufferList *abl = (AudioBufferList *)malloc(bufferListSizeNeeded);
    if (abl == NULL) {
        return;
    }

    OSStatus status = CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer(
        sampleBuffer,
        NULL,
        abl,
        bufferListSizeNeeded,
        NULL,
        NULL,
        kCMSampleBufferFlag_AudioBufferList_Assure16ByteAlignment,
        &blockBuffer
    );
    if (status != noErr || abl->mNumberBuffers == 0) {
        if (blockBuffer) CFRelease(blockBuffer);
        free(abl);
        return;
    }

    BOOL isFloat = (asbd->mFormatFlags & kAudioFormatFlagIsFloat) != 0;
    BOOL isNonInterleaved = (asbd->mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0;
    uint32_t outSamples = (uint32_t)frameCount * dstCh;
    int16_t *pcmOut = (int16_t *)malloc((size_t)outSamples * sizeof(int16_t));
    if (pcmOut == NULL) {
        if (blockBuffer) CFRelease(blockBuffer);
        free(abl);
        return;
    }

    BOOL valid = NO;
    if (isFloat && asbd->mBitsPerChannel == 32) {
        if (isNonInterleaved && abl->mNumberBuffers >= dstCh) {
            const float *ch0 = (const float *)abl->mBuffers[0].mData;
            const float *ch1 = (dstCh == 2) ? (const float *)abl->mBuffers[1].mData : ch0;
            uint32_t avail0 = ch0 ? (abl->mBuffers[0].mDataByteSize / sizeof(float)) : 0;
            uint32_t avail1 = ch1 ? (abl->mBuffers[dstCh == 2 ? 1 : 0].mDataByteSize / sizeof(float)) : 0;
            if (ch0 != NULL && ch1 != NULL && avail0 >= (uint32_t)frameCount && avail1 >= (uint32_t)frameCount) {
                for (uint32_t i = 0; i < (uint32_t)frameCount; i++) {
                    pcmOut[i * dstCh] = clamp_f32_to_i16(ch0[i]);
                    if (dstCh == 2) {
                        pcmOut[i * 2 + 1] = clamp_f32_to_i16(ch1[i]);
                    }
                }
                valid = YES;
            }
        } else if (!isNonInterleaved) {
            const float *interleaved = (const float *)abl->mBuffers[0].mData;
            uint32_t availFrames = interleaved
                ? (abl->mBuffers[0].mDataByteSize / (sizeof(float) * srcCh))
                : 0;
            if (interleaved != NULL && availFrames >= (uint32_t)frameCount) {
                for (uint32_t i = 0; i < (uint32_t)frameCount; i++) {
                    for (uint32_t c = 0; c < dstCh; c++) {
                        pcmOut[i * dstCh + c] = clamp_f32_to_i16(interleaved[i * srcCh + c]);
                    }
                }
                valid = YES;
            }
        }
    } else if (!isFloat && asbd->mBitsPerChannel == 16 && !isNonInterleaved) {
        const int16_t *interleaved = (const int16_t *)abl->mBuffers[0].mData;
        uint32_t availFrames = interleaved
            ? (abl->mBuffers[0].mDataByteSize / (sizeof(int16_t) * srcCh))
            : 0;
        if (interleaved != NULL && availFrames >= (uint32_t)frameCount) {
            for (uint32_t i = 0; i < (uint32_t)frameCount; i++) {
                for (uint32_t c = 0; c < dstCh; c++) {
                    pcmOut[i * dstCh + c] = interleaved[i * srcCh + c];
                }
            }
            valid = YES;
        }
    }

    if (valid && self.active) {
        cb(pcmOut, outSamples, sampleRate, dstCh, ctx);
    }

    free(pcmOut);
    if (blockBuffer) CFRelease(blockBuffer);
    free(abl);
}

@end

int rd_mac_sck_audio_supported(void) {
    if (@available(macOS 13.0, *)) {
        return 1;
    }
    return 0;
}

void *rd_mac_sck_audio_start(rd_sck_audio_cb cb, void *ctx) {
    if (cb == NULL) {
        return NULL;
    }
    if (@available(macOS 13.0, *)) {
        __block SCDisplay *targetDisplay = nil;
        dispatch_semaphore_t contentSem = dispatch_semaphore_create(0);
        [SCShareableContent getShareableContentExcludingDesktopWindows:NO
                                                  onScreenWindowsOnly:NO
                                                    completionHandler:^(SCShareableContent *content, NSError *error) {
            (void)error;
            if (content != nil && content.displays.count > 0) {
                targetDisplay = content.displays.firstObject;
            }
            dispatch_semaphore_signal(contentSem);
        }];
        dispatch_time_t timeout = dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC);
        if (dispatch_semaphore_wait(contentSem, timeout) != 0 || targetDisplay == nil) {
            return NULL;
        }

        SCContentFilter *filter = [[SCContentFilter alloc] initWithDisplay:targetDisplay
                                                     excludingApplications:@[]
                                                          exceptingWindows:@[]];
        SCStreamConfiguration *cfg = [[SCStreamConfiguration alloc] init];
        cfg.width = 2;
        cfg.height = 2;
        cfg.minimumFrameInterval = CMTimeMake(1, 2);
        cfg.capturesAudio = YES;
        cfg.excludesCurrentProcessAudio = YES;
        cfg.sampleRate = 48000;
        cfg.channelCount = 2;

        RDSckAudioCapturer *capturer = [[RDSckAudioCapturer alloc] init];
        capturer.callback = cb;
        capturer.userCtx = ctx;
        capturer.active = YES;
        capturer.sampleQueue = dispatch_queue_create("com.rd.mac.audio.sck", DISPATCH_QUEUE_SERIAL);

        SCStream *stream = [[SCStream alloc] initWithFilter:filter
                                              configuration:cfg
                                                   delegate:capturer];
        NSError *addErr = nil;
        if (![stream addStreamOutput:capturer
                                type:SCStreamOutputTypeAudio
                  sampleHandlerQueue:capturer.sampleQueue
                               error:&addErr] || addErr != nil) {
            capturer.active = NO;
            return NULL;
        }
        capturer.stream = stream;

        __block BOOL started = NO;
        dispatch_semaphore_t startSem = dispatch_semaphore_create(0);
        [stream startCaptureWithCompletionHandler:^(NSError *error) {
            started = (error == nil);
            dispatch_semaphore_signal(startSem);
        }];
        if (dispatch_semaphore_wait(startSem, dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC)) != 0 || !started) {
            capturer.active = NO;
            return NULL;
        }

        return (__bridge_retained void *)capturer;
    }
    return NULL;
}

void rd_mac_sck_audio_stop(void *handle) {
    if (handle == NULL) {
        return;
    }
    if (@available(macOS 13.0, *)) {
        RDSckAudioCapturer *capturer = (__bridge_transfer RDSckAudioCapturer *)handle;
        capturer.active = NO;
        SCStream *stream = capturer.stream;
        if (stream != nil) {
            dispatch_semaphore_t stopSem = dispatch_semaphore_create(0);
            [stream stopCaptureWithCompletionHandler:^(NSError *error) {
                (void)error;
                dispatch_semaphore_signal(stopSem);
            }];
            dispatch_semaphore_wait(stopSem, dispatch_time(DISPATCH_TIME_NOW, 1500 * NSEC_PER_MSEC));
            [stream removeStreamOutput:capturer type:SCStreamOutputTypeAudio error:nil];
        }
        if (capturer.sampleQueue != nil) {
            dispatch_sync(capturer.sampleQueue, ^{
                capturer.callback = NULL;
                capturer.userCtx = NULL;
            });
        }
        capturer.stream = nil;
    }
}
