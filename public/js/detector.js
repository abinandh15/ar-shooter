// Person detection. Returns poses as arrays of 33 normalized landmarks {x, y, visibility}
// (0..1 relative to the source frame).
//  - MediaPipe PoseLandmarker on the camera video (real mode)
//  - MockDetector: synthetic moving people for desktop testing (?mock)

const TASKS_VERSION = '0.10.14';
const TASKS_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VERSION}/vision_bundle.mjs`;
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export const MAX_PEOPLE = 4;

class PoseDetector {
  constructor(landmarker, video) {
    this.lm = landmarker;
    this.video = video;
    this.lastVideoTime = -1;
    this.lastTs = 0;
    this.poses = [];
  }
  /** Run detection if a new video frame is available. Returns current poses. */
  detect() {
    const v = this.video;
    if (v.readyState < 2 || v.currentTime === this.lastVideoTime) return this.poses;
    this.lastVideoTime = v.currentTime;
    const ts = Math.max(performance.now(), this.lastTs + 1);
    this.lastTs = ts;
    try {
      const res = this.lm.detectForVideo(v, ts);
      this.poses = res.landmarks || [];
    } catch (e) {
      console.warn('detect failed', e);
    }
    return this.poses;
  }
  get frameSize() {
    return { w: this.video.videoWidth || 1280, h: this.video.videoHeight || 720 };
  }
}

export async function createPoseDetector(video, onStatus = () => {}) {
  onStatus('Loading AI model…');
  const { FilesetResolver, PoseLandmarker } = await import(TASKS_URL);
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO',
    numPoses: MAX_PEOPLE,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  let lm;
  try {
    lm = await PoseLandmarker.createFromOptions(vision, opts('GPU'));
  } catch (e) {
    console.warn('GPU delegate failed, using CPU', e);
    lm = await PoseLandmarker.createFromOptions(vision, opts('CPU'));
  }
  onStatus('');
  return new PoseDetector(lm, video);
}

// ---------------- Mock (desktop testing) ----------------

/** Build a 33-landmark standing pose. cx = center x, top = head top y, h = height (all normalized). */
export function buildMockPose(cx, top, h, sway = 0) {
  const pts = Array.from({ length: 33 }, () => ({ x: cx, y: top, visibility: 0 }));
  const set = (i, x, y) => { pts[i] = { x, y, visibility: 0.99 }; };
  const u = h / 8; // ~head height
  const sh = u * 1.0; // half shoulder width
  set(0, cx, top + u * 0.55); // nose
  set(2, cx - u * 0.18, top + u * 0.45); set(5, cx + u * 0.18, top + u * 0.45); // eyes
  set(7, cx - u * 0.38, top + u * 0.5); set(8, cx + u * 0.38, top + u * 0.5); // ears
  const shY = top + u * 1.45;
  set(11, cx + sh, shY); set(12, cx - sh, shY); // shoulders (subject's left is image right)
  set(13, cx + sh * 1.25, shY + u * 1.3 + sway * u); set(14, cx - sh * 1.25, shY + u * 1.3 - sway * u);
  set(15, cx + sh * 1.15, shY + u * 2.5); set(16, cx - sh * 1.15, shY + u * 2.5);
  const hipY = top + u * 4.0;
  set(23, cx + sh * 0.6, hipY); set(24, cx - sh * 0.6, hipY);
  set(25, cx + sh * 0.65 + sway * u * 0.3, hipY + u * 1.9); set(26, cx - sh * 0.65 - sway * u * 0.3, hipY + u * 1.9);
  set(27, cx + sh * 0.7, top + h); set(28, cx - sh * 0.7, top + h);
  return pts;
}

export class MockDetector {
  constructor() { this.t0 = performance.now(); }
  get frameSize() { return { w: 1280, h: 720 }; }
  detect() {
    const t = (performance.now() - this.t0) / 1000;
    return [
      // Near person, strafing slowly.
      buildMockPose(0.5 + 0.22 * Math.sin(t * 0.6), 0.12, 0.85, Math.sin(t * 3)),
      // Far person, walking the other way.
      buildMockPose(0.5 - 0.35 * Math.sin(t * 0.35 + 1), 0.35, 0.4, Math.sin(t * 4)),
    ];
  }
}
