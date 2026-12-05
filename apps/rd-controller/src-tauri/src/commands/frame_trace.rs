//! Authenticated, opt-in pipeline diagnostic snapshots. Video protocol is unchanged.
use crate::conn::ConnManager;
use rd_proto::v0::{FrameTraceRequest, envelope};
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    seq: u32,
    pts_us: u64,
    compositor_unix_us: Option<u64>,
    callback_unix_us: Option<u64>,
    capture_ready_unix_us: Option<u64>,
    encode_start_unix_us: u64,
    encode_end_unix_us: u64,
    calibration_error_us: u32,
    reused_capture: bool,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    version: u32,
    recording: bool,
    capacity: u32,
    overwritten: u32,
    unmatched: u32,
    samples: Vec<Sample>,
}

#[tauri::command]
pub async fn frame_trace(
    device_id: String,
    window_id: String,
    action: String,
    max_samples: Option<u32>,
    state: State<'_, ConnManager>,
) -> Result<Snapshot, String> {
    if !matches!(action.as_str(), "start" | "read" | "stop") {
        return Err("不支持的帧测量操作".into());
    }
    let window_id = crate::commands::session::parse_window_id(&window_id)?;
    let conn = state.get_device(&device_id).ok_or("设备未连接")?;
    let response = conn
        .rpc(envelope::Msg::FrameTraceRequest(FrameTraceRequest {
            action,
            window_id,
            max_samples: max_samples.unwrap_or(4096),
        }))
        .await
        .map_err(|error| format!("帧测量通信失败，请确认两端版本均支持：{error:#}"))?;
    let reply = match response.msg {
        Some(envelope::Msg::FrameTraceReply(reply))
            if reply.version == 1 && reply.samples.len() <= 4096 =>
        {
            reply
        }
        Some(envelope::Msg::Error(error)) => return Err(error.message),
        _ => return Err("帧测量版本或响应不受支持".into()),
    };
    let samples = reply
        .samples
        .into_iter()
        .map(|sample| Sample {
            seq: sample.seq,
            pts_us: sample.pts_us,
            compositor_unix_us: (sample.compositor_unix_us != 0)
                .then_some(sample.compositor_unix_us),
            callback_unix_us: (sample.callback_unix_us != 0).then_some(sample.callback_unix_us),
            capture_ready_unix_us: (sample.capture_ready_unix_us != 0)
                .then_some(sample.capture_ready_unix_us),
            encode_start_unix_us: sample.encode_start_unix_us,
            encode_end_unix_us: sample.encode_end_unix_us,
            calibration_error_us: sample.calibration_error_us,
            reused_capture: sample.reused_capture,
        })
        .collect();
    Ok(Snapshot {
        version: reply.version,
        recording: reply.recording,
        capacity: reply.capacity,
        overwritten: reply.overwritten,
        unmatched: reply.unmatched,
        samples,
    })
}
