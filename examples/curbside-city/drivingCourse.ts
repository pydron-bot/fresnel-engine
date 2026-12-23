// A closed proving ground. +X runs right on entry, forward is -Z.
export const gates = [
  { x: 0, z: -38, cue: 'Launch straight' },
  { x: 4, z: -78, cue: 'Weave right' },
  { x: -4, z: -112, cue: 'Weave left' },
  { x: 0, z: -150, cue: 'Brake for the bend' },
  { x: 9, z: -171, cue: 'Turn right' },
  { x: 30, z: -180, cue: 'Hold the arc' },
  { x: 51, z: -171, cue: 'Catch the slide' },
  { x: 60, z: -150, cue: 'Straighten up' },
  { x: 60, z: -110, cue: 'Wet strip' },
  { x: 64, z: -72, cue: 'Change lanes' },
  { x: 60, z: -38, cue: 'Brake ahead' },
  { x: 60, z: 0, cue: 'Stop in the box' },
];

export function courseDistance(x: number, z: number) {
  return z < -150 ? Math.abs(Math.hypot(x - 30, z + 150) - 30) : Math.min(Math.abs(x), Math.abs(x - 60));
}

export function courseSurface(x: number, z: number) {
  if (courseDistance(x, z) > 12 || z > 22) return 'grass';
  return x > 30 && z >= -125 && z < -65 ? 'wet' : 'dry';
}

export class CourseRun {
  next = 0;
  seconds = 0;
  peakSlip = 0;
  get complete() {
    return this.next === gates.length;
  }
  get target() {
    return gates[this.next];
  }
  step(dt: number, x: number, z: number, speed: number, lateral: number) {
    if (this.complete || (this.seconds === 0 && speed < 0.1)) return;
    this.seconds += dt;
    if (speed > 5)
      this.peakSlip = Math.max(this.peakSlip, (Math.asin(Math.min(1, Math.abs(lateral) / speed)) * 180) / Math.PI);
    const dx = Math.abs(x - this.target.x),
      dz = Math.abs(z - this.target.z);
    const finish = this.next === gates.length - 1;
    if (finish ? dx <= 5 && dz <= 7 && speed < 1 : dx * dx + dz * dz <= 25) this.next++;
  }
}
