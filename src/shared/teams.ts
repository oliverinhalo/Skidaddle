/** One team hunts, the others run, and they take turns at it from round to round. */
export interface Team {
  name: string;
  /** Over every round since the teams were made. */
  points: number;
  /** How many of those rounds they hunted in. */
  hunts: number;
}

/** Colours, because those can be worn. The client shows each in its own: see `.team` in styles.css. */
export const TEAM_NAMES = ['Blue', 'Green', 'Yellow', 'Violet', 'Red', 'Grey'];

export const newTeams = (): Team[] => TEAM_NAMES.map((name) => ({ name, points: 0, hunts: 0 }));
