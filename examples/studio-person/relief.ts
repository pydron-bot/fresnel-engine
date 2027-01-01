import * as T from 'three/webgpu';

// A height sculpt in the flat pattern of each piece. The height and the
// moulds are discarded after baking. Both detail levels share the maps.
type Piece = 'face' | 'coat' | 'glove' | 'jeans';
const dimensions = { face: [768, 512], coat: [768, 256], glove: [256, 256], jeans: [256, 256] };
const cache = new Map<Piece, ReturnType<typeof bake>>();

export function relief(piece: Piece) {
  let pair = cache.get(piece);
  if (!pair) {
    pair = bake(piece);
    cache.set(piece, pair);
  }
  return pair;
}

function bake(piece: Piece) {
  const [width, height] = dimensions[piece];
  const field = new Float32Array(width * height);
  // An elliptical tool with a rounded shoulder. Negative depth carves a fold.
  function sculpt(cx: number, cy: number, a: number, b: number, depth: number, slope = 0) {
    const span = b + Math.abs(slope) * a;
    for (let y = Math.max(0, Math.floor(cy-span)); y < Math.min(height,cy+span); y++) {
      for (let x = Math.max(0, Math.floor(cx-a)); x < Math.min(width,cx+a); x++) {
        const r = ((x-cx)/a)**2 + ((y-cy-(x-cx)*slope)/b)**2;
        if (r < 1) field[y*width+x] += depth * (1-r)**2;
      }
    }
  }
  if (piece === 'face') {
    // Cupid's bow, lower lip and the break between them, in front projection.
    for (const s of [-1,1]) {
      sculpt(175+s*10,320,21,7,1.5,0.23*s);
      sculpt(175+s*12,328,19,3,-.9,-.09*s);
      sculpt(175+s*5,308,3,10,.44,-.35*s);
      for (let i=1;i<=7;i++) sculpt(175+s*3*i,334,1.6,4,-.17,.13*s);
    }
    sculpt(175,334,29,8,2);
    // Helix and antihelix in side projection, concha and tragus.
    for (let i=0;i<=84;i++) {
      const t=-2.55+i*.060;
      const x=619+30*Math.sin(t)+10*Math.cos(t);
      const y=249-47*Math.cos(t);
      sculpt(x,y,5,5,.48);
      sculpt(619+(x-619)*.79,249+(y-249)*.84,4,4,-.25);
    }
    sculpt(618,250,14,31,2.6,.64);
    sculpt(610,258,13,18,-2);
    sculpt(597,257,6,12,1.7);
    sculpt(618,285,13,13,1.6);
  } else if (piece === 'coat') {
    for (const s of [-1,1]) {
      for (let i=0;i<4;i++) {
        const x=256+s*(92+9*i);
        sculpt(x,130+i*31,56,9,1.3,-.22*s);
        sculpt(x,138+i*31,50,6,-.84,-.22*s);
      }
      sculpt(256+s*29,166,3,103,1.1);
    }
    // Compressed elbow and cuff, on the separate sleeve island.
    for (const [y,m] of [[94,.19],[109,-.24],[124,.21],[136,-.18],[204,.1],[219,-.06]]) {
      for (const x of [588,687]) {
        sculpt(x,y,54,6,1.4,m);
        sculpt(x,y+5,51,4,-.72,m);
      }
    }
  } else if (piece === 'glove') {
    // Hands occupy the top half. Roll each metacarpal down into the finger.
    for (let k=0;k<4;k++) {
      const x=161+k*21;
      sculpt(x,87+Math.abs(k-1.4)*2,13,16,3.4);
      sculpt(x,61,5,32,.77);
      sculpt(x,99,11,3,-.72);
    }
    for (const y of [108,116]) sculpt(128,y,113,2,-.47);
    // Leather grain, with a turned seam and two flex lines above the toe.
    for(let y=134;y<252;y++) for(let x=0;x<width;x++)
      field[y*width+x]=.09*Math.sin(1.31*x+2.8*Math.sin(y*1.72))+.06*Math.sin(1.6*y+.72*x);
    sculpt(128,211,120,3,-.86);
    for (const x of [25,231]) for (const y of [167,175]) sculpt(x,y,22,4,.82);
  } else {
    for (const y of [139,151,212,225,236]) for (let i=0;i<3;i++) {
      const x=42+i*86, m=.24*Math.sin(y+i);
      sculpt(x,y,41,7,1.08,m);
      sculpt(x,y+5,40,4,-.75,m);
    }
  }
  const rgb = new Uint8Array(width*height*4);
  const shade = new Uint8Array(width*height);
  for (let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const i=y*width+x, j=(height-y-1)*width+x;
    const sample = (dx:number, dy:number) => field[Math.max(0,Math.min(height-1,y+dy))*width+Math.max(0,Math.min(width-1,x+dx))];
    const nx=(sample(-1,0)-sample(1,0))*.5, ny=(sample(0,1)-sample(0,-1))*.5;
    const scale=127/Math.hypot(nx,ny,1);
    let cavity=0;
    for(const d of [2,5,9]) {
      const rim=(sample(d,0)+sample(-d,0)+sample(0,d)+sample(0,-d))*.25;
      cavity += Math.max(0,rim-field[i])/d;
    }
    shade[j]=Math.round(255*Math.exp(-.55*cavity));
    rgb[j*4]=Math.round(128+nx*scale);
    rgb[j*4+1]=Math.round(128+ny*scale);
    rgb[j*4+2]=Math.round(128+scale);
    rgb[j*4+3]=shade[j];
  }
  const normalMap = new T.DataTexture(rgb,width,height);
  const aoMap = new T.DataTexture(shade,width,height,T.RedFormat);
  for(const map of [normalMap,aoMap]) {
    map.generateMipmaps = true;
    map.magFilter = T.LinearFilter;
    map.minFilter = T.LinearMipmapLinearFilter;
    map.anisotropy = 4;
    if (piece === 'jeans') map.wrapT = T.RepeatWrapping;
    map.needsUpdate = true;
  }
  return { normalMap, aoMap };
}
