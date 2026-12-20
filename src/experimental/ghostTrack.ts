/** Packed ground poses at a bounded frequency. Frames are ms, cm, cm and milliradians. */
export interface GhostPose {
  x: number;
  z: number;
  yaw: number;
}
export class GhostTrack {
  private values: number[] = [];
  /** Decode a packed track, rejecting the entire payload on any malformed frame. */
  static read(source: unknown, seconds = 600) {
    const track = new GhostTrack();
    if (
      !Number.isFinite(seconds) ||
      seconds < 0 ||
      seconds > 600 ||
      !Array.isArray(source) ||
      !source.length ||
      source.length % 4 ||
      source.length > 4 * (Math.ceil(seconds * 5) + 1)
    )
      return track;
    let last = -200;
    for (let i = 0; i < source.length; i += 4) {
      const t = source[i];
      if (
        ![t, source[i + 1], source[i + 2], source[i + 3]].every(Number.isSafeInteger) ||
        t < last + 200 ||
        t > Math.round(seconds * 1000) ||
        Math.abs(source[i + 1]) > 1e7 ||
        Math.abs(source[i + 2]) > 1e7 ||
        Math.abs(source[i + 3]) > 3142
      )
        return track;
      last = t;
    }
    track.values = source.slice();
    return track;
  }
  toJSON() {
    return this.values.slice();
  }
  get length() {
    return this.values.length / 4;
  }
  get start() {
    return (this.values[0] ?? 0) / 1000;
  }
  get end() {
    return (this.values[this.values.length - 4] ?? 0) / 1000;
  }

  /** Append up to 5 Hz for ten minutes. Coordinates are metres, yaw is radians. */
  record(seconds: number, x: number, z: number, yaw: number) {
    const t = Math.round(seconds * 1000),
      data = this.values;
    if (
      !Number.isFinite(t) ||
      t < 0 ||
      seconds < 0 ||
      t > 600000 ||
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !Number.isFinite(yaw) ||
      Math.abs(x) > 1e5 ||
      Math.abs(z) > 1e5
    )
      return;
    if (data.length && t - data[data.length - 4] < 200) return;
    data.push(
      t,
      Math.round(x * 100),
      Math.round(z * 100),
      Math.round(Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 1000),
    );
  }
  /** Never interpolate through a respawn or lost segment. False leaves out untouched. */
  sample(seconds: number, out: GhostPose) {
    const t = Math.round(seconds * 1000000) * 0.001,
      v = this.values;
    if (!Number.isFinite(t) || v.length < 4 || t < v[0] || t > v[v.length - 4]) return false;
    let i = 0,
      j = this.length - 1;
    while (j - i > 1) {
      const m = (i + j) >>> 1;
      if (v[4 * m] <= t) i = m;
      else j = m;
    }
    i *= 4;
    j *= 4;
    const exact = t === v[i] ? i : t === v[j] ? j : -1;
    if (exact >= 0) {
      out.x = v[exact + 1] / 100;
      out.z = v[exact + 2] / 100;
      out.yaw = v[exact + 3] / 1000;
      return true;
    }
    // Skip discontinuities (teleports and dropped time).
    if (v[j] - v[i] > 600 || Math.hypot(v[j + 1] - v[i + 1], v[j + 2] - v[i + 2]) > 3000) return false;
    const f = (t - v[i]) / (v[j] - v[i]),
      delta = (v[j + 3] - v[i + 3]) / 1000;
    out.x = (v[i + 1] + (v[j + 1] - v[i + 1]) * f) * 0.01;
    out.z = (v[i + 2] + (v[j + 2] - v[i + 2]) * f) * 0.01;
    out.yaw = v[i + 3] * 0.001 + Math.atan2(Math.sin(delta), Math.cos(delta)) * f;
    return true;
  }
}
