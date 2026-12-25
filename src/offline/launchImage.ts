import { installWay, isInstalledApp } from './installOffer';

/**
 * The picture an iPhone or iPad shows from the tap on the icon until the game's page has drawn. iOS takes none from
 * the manifest and shows a white screen, unless the page has an `apple-touch-startup-image` of exactly this screen's
 * size when it is added to the Home Screen. This draws one for each way round: the game's first colour with its icon in
 * the middle, by default the page's `theme-color` and `apple-touch-icon`. Call it once; it does nothing outside iOS or in
 * the installed game. `icon` is a picture on this origin.
 */
export async function drawLaunchImages(opts: { background?: string; icon?: string } = {}): Promise<void> {
  const { userAgent, maxTouchPoints } = navigator;
  if (installWay({ userAgent, touchPoints: maxTouchPoints, installed: isInstalledApp(), prompt: false }) !== 'share') return;
  const background = opts.background ?? document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content ?? '#000000';
  const picture = opts.icon ?? document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.href;
  let icon: HTMLImageElement | null = null;
  if (picture) {
    icon = new Image();
    icon.src = picture;
    await icon.decode().catch(() => (icon = null));
  }
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  const canvas = document.createElement('canvas');
  for (const [orientation, width, height] of [['portrait', short, long], ['landscape', long, short]] as const) {
    canvas.width = width * devicePixelRatio;
    canvas.height = height * devicePixelRatio;
    const g = canvas.getContext('2d');
    if (!g) return;
    g.fillStyle = background;
    g.fillRect(0, 0, canvas.width, canvas.height);
    if (icon) {
      const size = 96 * devicePixelRatio;
      const x = (canvas.width - size) / 2;
      const y = (canvas.height - size) / 2;
      g.beginPath();
      g.roundRect(x, y, size, size, size * 0.225);
      g.clip();
      g.drawImage(icon, x, y, size, size);
    }
    const link = document.createElement('link');
    link.rel = 'apple-touch-startup-image';
    link.media = `(orientation: ${orientation})`;
    link.href = canvas.toDataURL('image/png');
    document.head.append(link);
  }
  canvas.width = 0; // Safari keeps a canvas's memory for a while; this one is as large as the screen.
}
