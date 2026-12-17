export declare const KIT_FILES: Record<string, readonly string[]>;
export declare const KIT_ORDER: readonly string[];
export declare const SOURCE_SPECIFIERS: readonly string[];
export declare function kitOf(srcRelPath: string): string | null;
export declare function kitSubpath(kit: string): string;
