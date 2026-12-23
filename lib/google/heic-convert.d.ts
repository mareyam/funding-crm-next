declare module 'heic-convert' {
  export default function convert(o: { buffer: ArrayBufferLike | Uint8Array; format: 'JPEG' | 'PNG'; quality?: number }): Promise<ArrayBuffer>;
}
