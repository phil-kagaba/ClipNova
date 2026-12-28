/**
 * Subject / face detection for smart cropping.
 *
 * DEV MOCK / NOT YET IMPLEMENTED: real face tracking needs a vision model (e.g. MediaPipe Face Detection,
 * AWS Rekognition, Google Video Intelligence) run on sampled frames. This module is the seam for it.
 *
 * Contract: given a local video path and a time range, return a horizontal/vertical focus point in [0,1]
 * (or a list of keyframes [{t, x, y}] for moving subjects). The renderer already accepts a static focus
 * point via edits.crop.{x,y}; keyframed tracking would extend videoFilter() with a sendcmd/crop expression.
 *
 * Current behaviour: returns the centre (0.5, 0.45 — slightly above centre, where faces usually are in
 * talking-head footage) and flags the result as a heuristic so the UI can say so.
 */
// eslint-disable-next-line no-unused-vars
export async function detectSubject({ videoPath, start, end }) {
  return { x: 0.5, y: 0.45, method: 'heuristic-center', isMock: true };
}
