// `Game` is what Studio hands to your script. The table “What `game` knows and does” lists all of it.
interface Game {
  readonly seesPlayer: boolean; readonly standing: boolean; readonly distance: number; readonly time: number; readonly dt: number; state: number;
  hasKey(name: string): boolean; lift(metres: number): void; turn(degrees: number): void; say(message: string): void;
}
