//! 96-bit optical marker: magic(16) + Unix milliseconds(48) + frame(16) + CRC16.
#[cfg(windows)]
pub const COLS: usize = 16;
#[cfg(windows)]
pub const ROWS: usize = 6;
#[cfg(windows)]
pub const CELL: i32 = 10;
pub fn encode(unix_ms: u64, frame: u16) -> [u8; 12] {
    let mut data = [0u8; 12];
    data[..2].copy_from_slice(&[0xD3, 0xA7]);
    data[2..8].copy_from_slice(&unix_ms.to_be_bytes()[2..]);
    data[8..10].copy_from_slice(&frame.to_be_bytes());
    let crc = crc16(&data[..10]);
    data[10..].copy_from_slice(&crc.to_be_bytes());
    data
}
fn crc16(data: &[u8]) -> u16 {
    let mut crc = 0xFFFFu16;
    for byte in data {
        crc ^= (*byte as u16) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 {
                (crc << 1) ^ 0x1021
            } else {
                crc << 1
            };
        }
    }
    crc
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn wire_vector() {
        assert_eq!(
            encode(1_796_345_678_901, 0x1234),
            [0xD3, 0xA7, 0x01, 0xA2, 0x3E, 0x8B, 0xCC, 0x35, 0x12, 0x34, 0xB9, 0x91]
        );
    }
}
