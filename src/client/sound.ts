// Sound effects: the same sound files and the same triggers as the Godot game (sfx.gd).

const cache = new Map<string, HTMLAudioElement>();
let muted = (() => {
  try {
    return localStorage.getItem("db.muted") === "1";
  } catch {
    return false;
  }
})();

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem("db.muted", value ? "1" : "0");
  } catch {
    /* private mode */
  }
}

export function play(name: string): void {
  if (muted) return;
  let base = cache.get(name);
  if (!base) {
    base = new Audio(`${import.meta.env.BASE_URL}game/audio/${name}.mp3`);
    base.volume = 0.6;
    cache.set(name, base);
  }
  const sound = base.cloneNode(true) as HTMLAudioElement;
  sound.volume = base.volume;
  sound.play().catch(() => {
    /* the browser blocks sound until the page is clicked once */
  });
}

/** The sound for one line of the game log, or nothing for lines that have none. */
export function playForLine(line: string): void {
  if (line.includes("fires a Gatling!")) play("gatling");
  else if (line.includes("Indiani!")) play("indians");
  else if (line.includes("Duello!")) play("duel");
  else if (line.includes("is out!")) play("death");
  else if (line.includes("Dynamite explodes")) play("dynamite");
  else if (line.includes("General Store")) play("generalstore");
  else if (/^(The train |A new line )/.test(line)) play("train");
  else if (line.includes("shoots at")) play("bang");
  else if (line.startsWith("Game over")) play("victory");
}
