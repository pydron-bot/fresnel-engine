/** Every line that is spoken, by the moment it belongs to. */
export type Speaker = 'maren' | 'ida' | 'jonas' | 'edda' | 'tor' | 'liv' | 'nils' | 'pia' | 'emeka' | 'you';

export interface Line {
  who: Speaker;
  text: string;
  /** Face to face rather than over the radio. */
  near?: boolean;
}

export const SPEAKERS: Record<Speaker, { name: string; role: string }> = {
  maren: { name: 'Maren', role: 'Harbour' },
  ida: { name: 'Ida', role: 'Dinghy' },
  jonas: { name: 'Jonas', role: 'The Teeth' },
  liv: { name: 'Liv', role: 'The Teeth' },
  nils: { name: 'Nils', role: 'The Teeth' },
  edda: { name: 'Edda', role: 'Skarv Light' },
  tor: { name: 'Tor', role: 'Solveig' },
  pia: { name: 'Pia', role: 'Solveig' },
  emeka: { name: 'Emeka', role: 'Solveig' },
  you: { name: 'You', role: 'Rescue Seven' },
};

const m = (text: string): Line => ({ who: 'maren', text });

export const LINES = {
  launch: [
    m('Rescue Seven, this is Skarv harbour. There’s weather coming, and it’s coming early.'),
    m('Ida Strand took her dinghy out past the channel buoys. She hasn’t come back. Go and get her, please.'),
  ],
  idaSeen: [m('That’s her sail, lying flat. Come up slowly and hold alongside. She’ll climb in.')],
  idaAboard: [
    { who: 'ida', text: 'I had it. I completely had it. Don’t tell my mother.', near: true },
    m('Good work, Seven. Now a harder one. The Halvorsens walked out to the Teeth at low water, and the water’s back.'),
    { who: 'ida', text: 'The skerries, west side. Go round the outside, there are rocks all through the middle.', near: true },
  ],
  dolphins: [{ who: 'ida', text: 'Look, look, on the bow! They’re racing us!', near: true }],
  teethSeen: [
    { who: 'jonas', text: 'Here! We’re here! There’s not much rock left!' },
    m('Take the east side, Seven. It’s the only bit of shelter they’ve got.'),
  ],
  teethAboard: [
    { who: 'nils', text: 'Can you make it go fast?', near: true },
    { who: 'liv', text: 'Please don’t make it go fast.', near: true },
    m('All of them? Oh, well done. Bring them in, the kettle’s on.'),
  ],
  dark: [
    m('That was close. That was very close.'),
    { who: 'ida', text: 'The light’s out. Skarv Light. It’s never out.', near: true },
  ],
  ashore: [
    m('They’re in, they’re warm. Seven, I’ve got two calls and one boat.'),
    m('The trawler Solveig is on Hammer Rock with three aboard. And Edda’s lamp is dead. Without it nobody finds anything out there tonight.'),
  ],
  chooseLight: [
    { who: 'you', text: 'The light first.' },
    m('Then be quick. There’s a spare breaker for the lamp in your locker. Her steps are on the north side.'),
  ],
  chooseTrawler: [
    { who: 'you', text: 'The Solveig first.' },
    m('In the dark, then. Hammer Rock is due north. Steer by the compass and listen for the surf.'),
  ],
  lightSeen: [{ who: 'edda', text: 'I see you, Seven. Hold her at the steps and throw me the breaker. I’ll do the rest.' }],
  lightOn: [
    { who: 'edda', text: 'There she goes. Forty years, and I never once got tired of that.' },
    { who: 'edda', text: 'Go on. I’ll keep her turning. Follow the beam north.' },
  ],
  adrift: [
    { who: 'tor', text: 'Mayday, Solveig. She’s breaking up. We’re going in the water. Three of us, three lamps.' },
    m('They’re spread out north of the rock. When the beam crosses them you’ll see them. They can’t last long in that cold.'),
  ],
  torAboard: [{ who: 'tor', text: 'Never mind me. Where are the others?', near: true }],
  piaAboard: [{ who: 'pia', text: 'I saw the light come on. I thought, well, that’s for us.', near: true }],
  emekaAboard: [{ who: 'emeka', text: 'I counted the beam. Eleven seconds. Eleven seconds. Eleven seconds.', near: true }],
  picked: [m('The Nordlys has just pulled one of them out, on her way past. They’re alive. Get the rest, Seven.')],
  adriftDone: [m('That’s everybody out of the water. Come home by the light, Seven.')],
  wreckSeen: [
    { who: 'tor', text: 'Seven! She’s grinding on the rock! Come in on the quarter and we’ll jump, one at a time!' },
    m('Watch behind you. The big ones come in threes.'),
  ],
  rogue: [{ who: 'tor', text: 'Big set! Get off, get off! Stand clear and turn into it!' }],
  rogueGone: [{ who: 'tor', text: 'It’s through! Come back in, quick now!' }],
  wreckGone: [
    { who: 'tor', text: 'That’s all of us. Go. There she goes. Twenty-two years.', near: true },
    m('You have all three? Then one more. Edda’s wall has gone and the sea’s in her kitchen. She’s on the steps with a lantern.'),
  ],
  eddaSeen: [{ who: 'edda', text: 'You took your time. Mind the bottom step, it isn’t there any more.' }],
  eddaAboard: [
    { who: 'edda', text: 'Forty years, and I leave it dark. Take me home.', near: true },
    m('Seven, I can’t give you a light. Give me two minutes. I’m going to knock on some doors.'),
  ],
  lanterns: [
    { who: 'edda', text: 'Would you look at that.', near: true },
    m('That’s every lantern in Skarv. Come home to them.'),
  ],
  returnLight: [{ who: 'pia', text: 'Keep the beam behind you and the harbour’s dead ahead.', near: true }],
  hullLow: [m('Seven, you’re taking water. Ease off and let her ride.')],
  sunk: [m('Seven? Seven! All right. We’ve got you. We’re starting that again.')],
  edge: [m('That’s far enough, Seven. Everyone who needs you is behind you.')],
  bump: [m('Mind the paint.')],
} satisfies Record<string, Line[]>;

export type LineSet = keyof typeof LINES;

export type Ending = 'light' | 'lanterns';
export const ENDINGS: Record<Ending, { title: string; text: string; other: string }> = {
  light: {
    title: 'The light held',
    text: 'Edda kept the lamp turning until morning. They say you could see it from the mainland.',
    other: 'Someone still wonders what the Solveig’s crew saw from that deck. Try the trawler first.',
  },
  lanterns: {
    title: 'Every lantern in Skarv',
    text: 'The light stayed dark that night. The whole village stood on the harbour wall and lit the way in.',
    other: 'Edda still wonders if the lamp would have caught. Try the light first.',
  },
};

/** Seconds a line stays up: a breath, and reading time. */
export const lineSeconds = (text: string): number => Math.max(2.2, 1.1 + text.length * 0.052);
