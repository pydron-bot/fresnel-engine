import { AudioBus, inSteps, musicDrumSteps, pictureLoader } from 'fresnel-engine';
import { CarEngineAudio, EngineModel, type EngineProfile } from 'fresnel-engine/vehicles';

/** A picture file: red above, blue below. (A game has its own, of course.) */
async function pictureFile(): Promise<string> {
  const canvas = Object.assign(document.createElement('canvas'), { width: 2, height: 2 }), paint = canvas.getContext('2d')!;
  paint.fillStyle = 'red';
  paint.fillRect(0, 0, 2, 1);
  paint.fillStyle = 'blue';
  paint.fillRect(0, 1, 2, 1);
  return URL.createObjectURL(await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!))));
}

/**
 * Load a picture without the page standing still while it is unpacked. Its rows come turned over, as the GPU wants them. With `once`
 * the unpacked copy goes as soon as the GPU has its own: 16 MB for a picture of 2048. For what is never sent again.
 */
export async function picturesWithoutAStop() {
  const url = await pictureFile(), map = await pictureLoader({ once: true }).loadAsync(url), model = await pictureLoader({ flipY: false }).loadAsync(url);
  const first = (image: ImageBitmap): string => {
    const paint = new OffscreenCanvas(2, 2).getContext('2d')!;
    paint.drawImage(image, 0, 0);
    return paint.getImageData(0, 0, 1, 1).data[0] ? 'red' : 'blue';
  };
  const result = { firstRow: first(map.image as ImageBitmap), firstRowForAModel: first(model.image as ImageBitmap), flipY: map.flipY };
  if (result.firstRow !== 'blue' || result.firstRowForAModel !== 'red') throw Error('The picture lies the wrong way up');
  return result;
}

const V8: EngineProfile = {
  idleRpm: 850, redlineRpm: 6500, pulses: 4, waveA: 'sawtooth', waveB: 'square', ratioB: 1, detuneB: -9, mixB: 0.45, drive: 1.7, cutoff: 280,
  loadOpen: 1300, rpmOpen: 900, noise: 0.12, lope: 0.06, lopeRate: 0.5, backfire: 0, gain: 0.5,
};

/** Behind the title: make all the sound that can be made before the player touches the page. The touch only turns it on. */
export async function soundBehindTheTitle() {
  const context = new AudioContext(), bus = new AudioBus({ context: () => context }), car = new CarEngineAudio(() => new EngineModel(V8, 45));
  bus.prepare();
  car.prepare(context);
  await inSteps(musicDrumSteps(context, ['punch', 'snap', 'closed']), () => new Promise((next) => setTimeout(next)));
  const before = bus.isEnabled;
  bus.toggle(); // In the game: in the handler of the first touch, with `context.resume()`.
  const result = { before, after: bus.isEnabled };
  bus.dispose();
  void context.close();
  return result;
}
