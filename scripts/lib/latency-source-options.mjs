import { resolve, extname } from 'node:path';

function optionValue(args, flag, fallback) {
  const at = args.indexOf(flag);
  if (at < 0) return fallback;
  if (at === args.length - 1 || args[at + 1].startsWith('--')) throw new Error(`${flag} requires a value`);
  if (args.lastIndexOf(flag) !== at) throw new Error(`Duplicate ${flag}`);
  return args[at + 1];
}
export function parseAgentBinary(args, root) {
  const value=optionValue(args,'--agent-bin','target/debug/rd-agent.exe');
  if(!value.trim() || extname(value).toLowerCase()!=='.exe') throw new Error('--agent-bin requires an executable file path');
  return resolve(root,value);
}
export function parseProbeCodec(args) {
  const codec=optionValue(args,'--codec','h264');
  if(!['h264','hevc','av1'].includes(codec)) throw new Error('--codec requires h264, hevc or av1');
  return codec;
}
export function parseSourceOptions(args) {
  const value = (flag, fallback) => optionValue(args, flag, fallback);
  const mode = value('--source-mode', 'gdi');
  const fps = Number(value('--source-fps', '60'));
  const size = value('--source-size', '800x600');
  if (!['gdi', 'cached', 'layered', 'gpu'].includes(mode)) throw new Error('--source-mode requires gdi, cached, layered or gpu');
  if (!Number.isSafeInteger(fps) || fps < 1 || fps > 240) throw new Error('--source-fps requires 1..240');
  if (mode === 'gdi' && fps !== 60) throw new Error('Custom source fps requires cached or layered mode; legacy GDI keeps its 16ms timer');
  const match = /^(\d+)x(\d+)$/.exec(size);
  if (!match) throw new Error('--source-size requires WxH');
  const width = Number(match[1]), height = Number(match[2]);
  if (width < 320 || height < 240 || width > 16384 || height > 16384) throw new Error('Source dimensions must fit the marker: 320x240..16384x16384');
  return { mode, fps, size, width, height };
}

export function parseOpticalReadback(args) {
  const mode = optionValue(args, '--optical-readback', 'main');
  if (!['main', 'roi', 'roi-gpu', 'off'].includes(mode)) throw new Error('--optical-readback requires main, roi, roi-gpu or off');
  if (mode === 'off' && (args.includes('--gate') || args.includes('--trace-source')))
    throw new Error('Without optical readback no source latency gate or source-paint association is possible');
  return mode;
}

export function parseInlineLimit(args) {
  const bytes = Number(optionValue(args, '--ipc-inline-limit', '0'));
  if (!Number.isSafeInteger(bytes) || (bytes !== 0 && (bytes < 1024 || bytes > 32768)))
    throw new Error('--ipc-inline-limit requires 0 or 1024..32768; debug controller only');
  return bytes;
}

export function sourceReadyMatchesConfiguration(ready, config) {
  return ready?.initialShowUpdateReturned === true && Number.isSafeInteger(config?.width)
    && config.width > 0 && Number.isSafeInteger(config.height) && config.height > 0
    && ready.width === config.width && ready.height === config.height;
}

/** Four distinct extent sentinels, not merely a large declared canvas. */
export function sourceExtentValid(samples, width, height) {
  if (!Array.isArray(samples) || samples.length !== 4) return false;
  const points = [[8, 8], [width - 8, 8], [8, height - 8], [width - 8, height - 8]];
  return points.every(([x, y], index) => {
    const sample = samples[index]; const rgb = sample?.rgb;
    return sample?.x === x && sample.y === y && Array.isArray(rgb) && rgb.length === 3
      && rgb.every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255)
      && rgb[0] >= 180 && rgb[1] <= 80 && rgb[2] >= 180;
  });
}
