// PCM (stereo, przeplatane) -> bajty pliku: MP3 320 kbps albo surowe WAV (nagłówek dopisuje proces główny).
import { Mp3Encoder } from '@breezystack/lamejs';
import type { RecordFormat } from '../../shared/types';

export function createEncoder(format: RecordFormat, sampleRate: number) {
  if (format === 'wav') return { encode: (pcm: Int16Array) => new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), finish: () => new Uint8Array(0) };
  const mp3 = new Mp3Encoder(2, sampleRate, 320);
  return {
    encode(pcm: Int16Array) {
      const left = new Int16Array(pcm.length / 2), right = new Int16Array(pcm.length / 2);
      for (let i = 0; i < left.length; i++) { left[i] = pcm[2 * i]; right[i] = pcm[2 * i + 1]; }
      return new Uint8Array(mp3.encodeBuffer(left, right));
    },
    finish: () => new Uint8Array(mp3.flush()),
  };
}
