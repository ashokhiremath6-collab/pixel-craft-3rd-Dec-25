import { useState } from "react";

export function GpayQrImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <div className="flex flex-col items-center gap-1.5 py-2">
      <img
        src={src}
        alt="Vendor GPay payment QR code"
        className="w-48 h-48 object-contain rounded-md border bg-white p-2"
        onError={() => setFailed(true)}
      />
      <p className="text-xs text-muted-foreground">Scan with a UPI app and verify the payee before paying.</p>
    </div>
  );
}