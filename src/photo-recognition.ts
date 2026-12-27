/**
 * Free, on-device object detection for common foods (COCO-SSD, TensorFlow.js).
 * Photos stay in browser memory, not sent to the model host. We only download weights.
 * These labels are suggestions, not a complete food catalog or a quantity/expiry detector.
 */
import type { ObjectDetection } from "@tensorflow-models/coco-ssd";
const foodLabels: Readonly<Record<string, string>> = {
  banana: "Chuối",
  apple: "Táo",
  orange: "Cam",
  broccoli: "Bông cải xanh",
  carrot: "Cà rốt",
  sandwich: "Bánh mì sandwich",
  "hot dog": "Hot dog",
  pizza: "Pizza",
  donut: "Bánh donut",
  cake: "Bánh ngọt",
};
let modelPromise: Promise<ObjectDetection> | null = null;
async function model() {
  if (!modelPromise)
    modelPromise = (async () => {
      const tf = await import("@tensorflow/tfjs");
      const coco = await import("@tensorflow-models/coco-ssd");
      // CPU fallback avoids blocking when WebGL isn't supported (some phones/headless).
      try {
        if (!(await tf.setBackend("webgl"))) await tf.setBackend("cpu");
      } catch {
        await tf.setBackend("cpu");
      }
      await tf.ready();
      // Prefer the exact public model downloaded and hash-verified during build.
        // If unavailable, the original pinned package's official URL remains a fallback.
        try {
          const ready = await fetch('/photo-model/ready.json', {cache:'no-store'});
          if (ready.ok && (await ready.json()).version === 1) {
            return await coco.load({base:'lite_mobilenet_v2', modelUrl: new URL('/photo-model/model.json', location.origin).href});
          }
        } catch {}
        return coco.load({base:'lite_mobilenet_v2'});
    })().catch((error) => {
      modelPromise = null;
      throw error;
    });
  return modelPromise;
}
export async function recognizeFoodPhoto(
  file: File,
): Promise<{ label: string; confidence: number }[]> {
  if (
    !file.type.startsWith("image/") ||
    file.size === 0 ||
    file.size > 12 * 1024 * 1024
  )
    throw new Error("Chọn ảnh không rỗng, tối đa 12 MB.");
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Không đọc được ảnh."));
      image.src = url;
    });
    if (!image.naturalWidth || !image.naturalHeight)
      throw new Error("Ảnh không hợp lệ.");
    const scale = Math.min(
      1,
      960 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Thiết bị không hỗ trợ nhận diện ảnh.");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const detector = await model();
    const detections = await detector.detect(canvas, 20, 0.45);
    const byLabel = new Map<string, number>();
    for (const d of detections) {
      const label = foodLabels[d.class];
      if (label && Number.isFinite(d.score))
        byLabel.set(label, Math.max(d.score, byLabel.get(label) ?? 0));
    }
    return [...byLabel]
      .map(([label, confidence]) => ({ label, confidence }))
      .sort((a, b) => b.confidence - a.confidence);
  } finally {
    URL.revokeObjectURL(url);
  }
}
