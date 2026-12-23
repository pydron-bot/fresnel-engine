export interface Picture {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export interface Limits {
  area?: number;
  block?: number;
}
export declare const NOTICE: number;
export declare const BLOCK: number;
export declare const LIMITS: Required<Limits>;
export declare function compare(
  expected: Picture,
  actual: Picture,
  limits?: Limits,
): { same: boolean; area: number; block: number; at: { x: number; y: number }; mean: number; difference: Picture };
export declare function blank(picture: Picture): boolean;
