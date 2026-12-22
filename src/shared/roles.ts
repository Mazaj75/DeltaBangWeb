// Secret roles and the teams that win with them. Port of roles.gd.
// Only the Sheriff (warden) is revealed at the start; everyone else's role stays hidden until they die.

export const WARDEN = "warden";
export const DEPUTY = "deputy";
export const BANDIT = "bandit";
export const DRIFTER = "drifter";

export const TEAM_LAW = "law";
export const TEAM_BANDITS = "bandits";
export const TEAM_DRIFTER = "drifter";

/** Role line-up for each supported table size. */
export const LINEUPS: Record<number, string[]> = {
  4: [WARDEN, BANDIT, BANDIT, DRIFTER],
  5: [WARDEN, DEPUTY, BANDIT, BANDIT, DRIFTER],
  6: [WARDEN, DEPUTY, BANDIT, BANDIT, BANDIT, DRIFTER],
  7: [WARDEN, DEPUTY, DEPUTY, BANDIT, BANDIT, BANDIT, DRIFTER],
  // Dodge City, 8 players: two Renegades, each playing alone.
  8: [WARDEN, DEPUTY, DEPUTY, BANDIT, BANDIT, BANDIT, DRIFTER, DRIFTER],
};

/** Dodge City, 3 players: Deputy, Outlaw and Renegade, all revealed, each with a goal. */
export const THREE_PLAYER = [DEPUTY, BANDIT, DRIFTER];

/** The role each role must eliminate in the 3-player game. */
export const THREE_PLAYER_GOAL: Record<string, string> = {
  [DEPUTY]: DRIFTER,
  [DRIFTER]: BANDIT,
  [BANDIT]: DEPUTY,
};

/** The names printed on the BANG! role cards. */
export const NAMES: Record<string, string> = {
  [WARDEN]: "Sheriff",
  [DEPUTY]: "Deputy Sheriff",
  [BANDIT]: "Outlaw",
  [DRIFTER]: "Renegade",
};

export const GOALS: Record<string, string> = {
  [WARDEN]: "Eliminate every Outlaw and the Renegade.",
  [DEPUTY]: "Protect the Sheriff. You win with them.",
  [BANDIT]: "Take down the Sheriff.",
  [DRIFTER]: "Be the last one standing.",
};

export const TEAM_NAMES: Record<string, string> = {
  [TEAM_LAW]: "The Sheriff and Deputies",
  [TEAM_BANDITS]: "The Outlaws",
  [TEAM_DRIFTER]: "The Renegade",
  [DEPUTY]: "The Deputy",
  [BANDIT]: "The Outlaw",
};

/** Unshuffled roles for a table of `count` players, or [] if unsupported. */
export function lineup(count: number): string[] {
  return [...(LINEUPS[count] ?? [])];
}

export function displayName(role: string): string {
  return NAMES[role] ?? "Unknown";
}

export function goal(role: string): string {
  return GOALS[role] ?? "";
}

export function teamName(team: string): string {
  return TEAM_NAMES[team] ?? team;
}

/** "The Outlaws win" / "The Renegade wins". Solo winners (3 players) are role ids. */
export function winText(team: string): string {
  const single = team === TEAM_DRIFTER || team === DEPUTY || team === BANDIT;
  return `${teamName(team)} ${single ? "wins" : "win"}`;
}

/** The line-up for `count` players. Dodge City's 3-player and 8-player games need its rules. */
export function lineupFor(count: number, dodgeCity: boolean): string[] {
  if (dodgeCity && count === 3) return [...THREE_PLAYER];
  if (count === 8 && !dodgeCity) return [];
  return [...(LINEUPS[count] ?? [])];
}

/** Whether a role is on the winning team. */
export function isWinner(role: string, team: string, seat = -1): boolean {
  if (team.startsWith("seat:")) return team === `seat:${seat}`; // Wild West Show: the last one in play.
  if (team === role) return true; // A solo winner (3 players) wins alone.
  switch (team) {
    case TEAM_LAW:
      return role === WARDEN || role === DEPUTY;
    case TEAM_BANDITS:
      return role === BANDIT;
    case TEAM_DRIFTER:
      return role === DRIFTER;
  }
  return false;
}
