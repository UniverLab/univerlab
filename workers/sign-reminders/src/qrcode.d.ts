// The qrcode dependency ships no TypeScript definitions; this mirrors the
// declaration the signing flow keeps beside its seal page: the pure module
// matrix the seal renderer uses, never the renderers (their browser build
// needs a canvas, which workerd has not).
declare module 'qrcode' {
  const QRCode: {
    create(text: string, opts?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' }): { modules: { size: number; data: Uint8Array } };
  };
  export default QRCode;
}
