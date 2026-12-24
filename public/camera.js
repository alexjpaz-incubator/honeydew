// The live camera, for taking photos one after another without leaving the page.
const EDGE = 1600; // long edge of a photo

// Shows the camera in `video`. Answers { shoot, stop }: shoot resolves to a JPEG of what the video shows.
// Throws when there is no camera or it isn't allowed.
export async function openCamera(video) {
  if (!navigator.mediaDevices) throw new Error('No camera');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } } });
  video.srcObject = stream;
  await video.play().catch(() => {});
  return {
    shoot() {
      if (!video.videoWidth) return null;
      // Only the part that can be seen: the video fills its box and is cut off at the sides (object-fit: cover).
      const box = video.getBoundingClientRect();
      const zoom = Math.max(box.width / video.videoWidth, box.height / video.videoHeight);
      const [w, h] = [box.width / zoom, box.height / zoom];
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, EDGE / Math.max(w, h));
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      canvas.getContext('2d').drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
      return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    },
    stop() {
      for (const track of stream.getTracks()) track.stop();
      if (video.srcObject === stream) video.srcObject = null;
    },
  };
}
