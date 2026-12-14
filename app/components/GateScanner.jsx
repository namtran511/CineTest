"use client";
import { useEffect, useRef, useState } from "react";
export default function GateScanner({ found }) {
  const [active, start] = useState(false),
    [message, set] = useState("");
  const video = useRef(null);
  useEffect(() => {
    if (!active) return;
    let stream,
      timer,
      done = false;
    async function scan() {
      try {
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
        });
        if (done) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        while (!done) {
          const [hit] = await detector.detect(video.current);
          if (!done && hit && /^(CV[A-F0-9]{10}|[A-F0-9]{20})$/i.test(hit.rawValue)) {
            found(hit.rawValue.toUpperCase());
            start(false);
            set("Kiểm tra đúng ghế và độ tuổi trước khi xác nhận.");
            return;
          }
          await new Promise((resolve) => {
            timer = setTimeout(resolve, 300);
          });
        }
      } catch {
        if (!done) {
          set("Không mở được trình quét. Hãy nhập mã hoặc dùng máy quét tại quầy.");
          start(false);
        }
      }
    }
    scan();
    return () => {
      done = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [active, found]);
  return (
    <div>
      <button
        className="mg-secondary"
        onClick={() => {
          set("");
          start(!active);
        }}
      >
        {active ? "Dừng camera" : "Quét QR"}
      </button>{" "}
      <span role="status">{message}</span>
      {active && <video ref={video} muted playsInline style={{ width: "100%", maxWidth: 350 }} />}
    </div>
  );
}
