declare module 'qrcode' {
  export interface QRCodeSymbol {
    size: number;
    data: Uint8Array;
  }

  export interface QRCodeInstance {
    modules: QRCodeSymbol;
  }

  export function create(
    text: string,
    options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' }
  ): QRCodeInstance;

  const QRCode: { create: typeof create };
  export default QRCode;
}
