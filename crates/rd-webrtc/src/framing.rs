//! 跨浏览器安全 9 字节 WebRTC DataChannel 分片与重组协议（与 `apps/rd-web/protocol.js` 对齐）。
//!
//! 格式（大端序）：
//! `[u32 BE msg_id][u16 BE chunk_idx][u16 BE total_chunks][u8 channel_flags][payload...]`
//! - 跨浏览器 SCTP 单消息安全上限：15 KiB (`MAX_CHUNK_BYTES = 15 * 1024`)；
//! - `channel_flags`：`0x01` = 控制信道，`0x02` = 媒体信道，bit 7 (`0x80`) = 关键帧标记；
//! - 乱序与半包有界缓存（最多 `MAX_INFLIGHT_MSGS` 条在途消息，防止丢包导致内存增长）。

use std::collections::{HashMap, VecDeque};

use thiserror::Error;

/// 9 字节分片头长度。
pub const FRAME_HEADER_LEN: usize = 9;
/// 跨浏览器 WebRTC DataChannel 单分片净荷安全上限（15 KiB）。
pub const MAX_CHUNK_BYTES: usize = 15 * 1024;
/// 有界在途重组消息槽位上限。
pub const MAX_INFLIGHT_MSGS: usize = 64;
/// 单条重组消息总字节上限（16 MiB，防畸形包放大攻击）。
pub const MAX_MESSAGE_BYTES: usize = 16 * 1024 * 1024;

pub const CHANNEL_CTRL: u8 = 0x01;
pub const CHANNEL_MEDIA: u8 = 0x02;
pub const FLAG_KEYFRAME: u8 = 0x80;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum FramingError {
    #[error("payload exceeds maximum message limit ({0} bytes)")]
    PayloadTooLarge(usize),
    #[error("chunk too short ({0} bytes < {FRAME_HEADER_LEN})")]
    ChunkTooShort(usize),
    #[error("invalid chunk header: idx={idx}, total={total}")]
    InvalidHeader { idx: u16, total: u16 },
    #[error("reconstructed size exceeds limit")]
    ReassemblyTooLarge,
}

/// 将单条完整消息切分为 `<= FRAME_HEADER_LEN + MAX_CHUNK_BYTES` 的分片集合。
pub fn chunk_message(
    msg_id: u32,
    channel_flags: u8,
    payload: &[u8],
) -> Result<Vec<Vec<u8>>, FramingError> {
    if payload.len() > MAX_MESSAGE_BYTES {
        return Err(FramingError::PayloadTooLarge(payload.len()));
    }
    let total_chunks = if payload.is_empty() {
        1usize
    } else {
        payload.len().div_ceil(MAX_CHUNK_BYTES)
    };
    let total_u16 =
        u16::try_from(total_chunks).map_err(|_| FramingError::PayloadTooLarge(payload.len()))?;

    let mut out = Vec::with_capacity(total_chunks);
    for idx in 0..total_chunks {
        let start = idx * MAX_CHUNK_BYTES;
        let end = (start + MAX_CHUNK_BYTES).min(payload.len());
        let slice = &payload[start..end];
        let mut buf = Vec::with_capacity(FRAME_HEADER_LEN + slice.len());
        buf.extend_from_slice(&msg_id.to_be_bytes());
        buf.extend_from_slice(&(idx as u16).to_be_bytes());
        buf.extend_from_slice(&total_u16.to_be_bytes());
        buf.push(channel_flags);
        buf.extend_from_slice(slice);
        out.push(buf);
    }
    Ok(out)
}

struct PartialMsg {
    flags: u8,
    total_chunks: usize,
    received: usize,
    total_bytes: usize,
    parts: Vec<Option<Vec<u8>>>,
}

/// 已重组完成的完整消息。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReassembledMessage {
    pub msg_id: u32,
    pub channel_flags: u8,
    pub payload: Vec<u8>,
}

/// 拥塞 P 帧丢弃判定（当底层 DataChannel 积压超阈值时仅丢非关键帧，保关键帧与控制流）。
pub fn should_shed_media_frame(buffered_amount: usize, threshold: usize, is_keyframe: bool) -> bool {
    !is_keyframe && buffered_amount > threshold
}

/// 有界分片重组器（支持乱序到达、重复分片去重、超容量淘汰最老半包）。
#[derive(Default)]
pub struct Reassembler {
    inflight: HashMap<u32, PartialMsg>,
    order: VecDeque<u32>,
}

impl Reassembler {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn inflight_len(&self) -> usize {
        self.inflight.len()
    }

    /// 推入一片 9 字节头分片；集齐后返回完整消息。
    pub fn push_chunk(&mut self, chunk: &[u8]) -> Result<Option<ReassembledMessage>, FramingError> {
        if chunk.len() < FRAME_HEADER_LEN {
            return Err(FramingError::ChunkTooShort(chunk.len()));
        }
        let msg_id = u32::from_be_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        let idx = u16::from_be_bytes([chunk[4], chunk[5]]) as usize;
        let total = u16::from_be_bytes([chunk[6], chunk[7]]) as usize;
        let flags = chunk[8];
        if total == 0 || idx >= total {
            return Err(FramingError::InvalidHeader {
                idx: idx as u16,
                total: total as u16,
            });
        }
        let body = &chunk[FRAME_HEADER_LEN..];

        // 单片快路径：免分配 PartialMsg 与 HashMap 插删
        if total == 1 {
            return Ok(Some(ReassembledMessage {
                msg_id,
                channel_flags: flags,
                payload: body.to_vec(),
            }));
        }

        if !self.inflight.contains_key(&msg_id) {
            while self.inflight.len() >= MAX_INFLIGHT_MSGS {
                if let Some(evict_id) = self.order.pop_front() {
                    self.inflight.remove(&evict_id);
                } else {
                    break;
                }
            }
            self.order.push_back(msg_id);
            self.inflight.insert(
                msg_id,
                PartialMsg {
                    flags,
                    total_chunks: total,
                    received: 0,
                    total_bytes: 0,
                    parts: vec![None; total],
                },
            );
        }

        let entry = self.inflight.get_mut(&msg_id).expect("inserted above");
        if entry.total_chunks != total {
            return Err(FramingError::InvalidHeader {
                idx: idx as u16,
                total: total as u16,
            });
        }
        if entry.parts[idx].is_none() {
            let next_bytes = entry.total_bytes.saturating_add(body.len());
            if next_bytes > MAX_MESSAGE_BYTES {
                self.inflight.remove(&msg_id);
                return Err(FramingError::ReassemblyTooLarge);
            }
            entry.total_bytes = next_bytes;
            entry.parts[idx] = Some(body.to_vec());
            entry.received += 1;
        }

        if entry.received < entry.total_chunks {
            return Ok(None);
        }

        let completed = self.inflight.remove(&msg_id).expect("completed exists");
        self.order.retain(|&id| id != msg_id);
        let mut payload = Vec::with_capacity(completed.total_bytes);
        for part in completed.parts.into_iter().flatten() {
            payload.extend_from_slice(&part);
        }
        Ok(Some(ReassembledMessage {
            msg_id,
            channel_flags: completed.flags,
            payload,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunk_and_reassemble_small_and_large_frames() {
        let small = b"hello-ctrl".to_vec();
        let small_chunks = chunk_message(1, CHANNEL_CTRL, &small).unwrap();
        assert_eq!(small_chunks.len(), 1);
        let mut r = Reassembler::new();
        let msg = r.push_chunk(&small_chunks[0]).unwrap().unwrap();
        assert_eq!(msg.msg_id, 1);
        assert_eq!(msg.channel_flags, CHANNEL_CTRL);
        assert_eq!(msg.payload, small);

        // 50 KiB -> 4 chunks (15+15+15+5 KiB)
        let large: Vec<u8> = (0..(50 * 1024)).map(|i| (i % 251) as u8).collect();
        let chunks = chunk_message(42, CHANNEL_MEDIA | FLAG_KEYFRAME, &large).unwrap();
        assert_eq!(chunks.len(), 4);
        // 乱序到达 + 重复片去重
        assert!(r.push_chunk(&chunks[2]).unwrap().is_none());
        assert!(r.push_chunk(&chunks[0]).unwrap().is_none());
        assert!(r.push_chunk(&chunks[0]).unwrap().is_none());
        assert!(r.push_chunk(&chunks[3]).unwrap().is_none());
        let done = r.push_chunk(&chunks[1]).unwrap().unwrap();
        assert_eq!(done.msg_id, 42);
        assert_eq!(done.channel_flags, CHANNEL_MEDIA | FLAG_KEYFRAME);
        assert_eq!(done.payload, large);
        assert_eq!(r.inflight_len(), 0);
    }

    #[test]
    fn rejects_invalid_chunks_and_evicts_stale_inflight() {
        let mut r = Reassembler::new();
        assert_eq!(
            r.push_chunk(&[1, 2, 3]),
            Err(FramingError::ChunkTooShort(3))
        );
        // idx >= total
        assert_eq!(
            r.push_chunk(&[0, 0, 0, 1, 0, 2, 0, 2, CHANNEL_MEDIA, 9]),
            Err(FramingError::InvalidHeader { idx: 2, total: 2 })
        );

        // 塞入超过 MAX_INFLIGHT_MSGS 条未完成消息，触发有界淘汰
        for id in 1..=(MAX_INFLIGHT_MSGS as u32 + 10) {
            let mut chunk = Vec::from(id.to_be_bytes());
            chunk.extend_from_slice(&0u16.to_be_bytes());
            chunk.extend_from_slice(&2u16.to_be_bytes());
            chunk.push(CHANNEL_MEDIA);
            chunk.push(0xaa);
            assert!(r.push_chunk(&chunk).unwrap().is_none());
        }
        assert!(r.inflight_len() <= MAX_INFLIGHT_MSGS);
    }

    #[test]
    fn p_frame_shedding_keeps_keyframes() {
        assert!(!should_shed_media_frame(2 * 1024 * 1024, 1024 * 1024, true));
        assert!(should_shed_media_frame(2 * 1024 * 1024, 1024 * 1024, false));
        assert!(!should_shed_media_frame(512 * 1024, 1024 * 1024, false));
    }
}
