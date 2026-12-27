// `scene`, `camera`, `renderer` and the ground’s `heightAt` are your game’s own.
declare const THREE: typeof import('three/webgpu');
declare const scene: import('three/webgpu').Scene;
declare const camera: import('three/webgpu').PerspectiveCamera;
declare const renderer: import('three/webgpu').WebGPURenderer;
declare const pipeline: import('fresnel-engine/webgpu').GamePipeline;
declare const heightAt: (x: number, z: number) => number;
declare const dt: number;
declare const time: number;
