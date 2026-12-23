// Cavern pieces — the level designer's toolkit.
//
// A sector's letter stretch is flown through a chain of these pieces. Each
// piece is authored in its own local units: it starts at (0, 0) with a
// corridor of radius 6.5 heading right, and ends at (len, exitY) with the same
// corridor, so any piece can follow any other.
//
//   zones   boxes that are solid rock...
//   carves  ...except where these tunnels (tapered capsules) cut through them
//   blobs   extra rock anywhere: pillars, stalactites, islands
//   rail    the line the camera follows (so a piece can take the camera UP)
//   pace    a fork with a dead end. On the right path the camera scrolls on
//           as normal; once the ship enters the `trap` box (the dead-end
//           branch) it STOPS and follows the ship both ways (camera x
//           `from`..`to`) so you can back out. Back at the mouth of the right
//           path, it scrolls on again. Over once the ship passes `release`.
//           `route` is the way through: chevrons light it up if the player
//           lingers in the trap.
//   limpets wall turrets: [x, y, dirX, dirY] = start inside the tunnel, walk
//           along dir until rock — the turret clings there, facing back out
//   hidden  turrets down in floor pits / up in ceiling pockets: straight shots
//           hit the pit walls, so only missiles (which crawl along the rock)
//           can reach them. They pay well.
//   gems    bonus crystals (bait for the dead ends)
//   mirror  may be flipped top-to-bottom for variety (dead end up or down)
//
// Numbers to keep in mind: the screen is 32 x 18 units, the ship's look range
// adds 3.6 up and down, the ship is ~2.5 long, a letter bubble is ~2 across.

export type Seg = [ax: number, ay: number, bx: number, by: number, ra: number, rb: number];
export type Box = [x0: number, y0: number, x1: number, y1: number];

export interface PieceDef {
  name: string;
  len: number;
  exitY: number;
  zones: Box[];
  carves: Seg[];
  blobs?: Seg[];
  rail: [number, number][];
  /** trap: the dead-end branch (a box). While the ship is in it the camera stops and
   *  follows the ship both ways; anywhere else in the stretch it scrolls on as usual. */
  pace?: { from: number; to: number; release: number; trap: Box };
  /** The way through a pace stretch. If the player hesitates, chevrons light it up. */
  route?: [number, number][];
  limpets?: [number, number, number, number][];
  /** Turrets tucked into pits/pockets where straight shots can't reach — only missiles get them. */
  hidden?: [number, number, number, number][];
  gems?: [number, number][];
  mirror?: boolean;
  /** No enemy waves or letter drops while the camera is in this piece (vertical shafts). */
  quiet?: boolean;
}

export const CORRIDOR = 6.5;
const R = CORRIDOR;

/** A tunnel through points [x, y, radius]. */
function tunnel(pts: [number, number, number][]): Seg[] {
  const out: Seg[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    out.push([a[0], a[1], b[0], b[1], a[2], b[2]]);
  }
  return out;
}
/** A rock column hanging from the ceiling (dir -1) or rising from the floor (dir 1), tip at tipY. */
const column = (x: number, tipY: number, dir: 1 | -1, r: number): Seg => [x, tipY - dir * 30, x, tipY, r * 1.35, r];

export const PIECES: Record<string, PieceDef> = {
  // ---- open space -> cave: a wide funnel that narrows to the tunnel -----------
  mouth: {
    name: 'mouth', len: 34, exitY: 0,
    zones: [[0, -16, 38, 16]],
    carves: [[-8, 0, 12, 0, 26, R], [12, 0, 38, 0, R, R]],
    rail: [[0, 0], [34, 0]],
  },
  // ---- cave -> open space ---------------------------------------------------------
  exit: {
    name: 'exit', len: 36, exitY: 0,
    zones: [[-4, -16, 36, 16]],
    carves: [[-4, 0, 16, 0, R, R], [16, 0, 38, 0, R, 26]],
    rail: [[0, 0], [36, 0]],
  },
  // ---- a snaking tunnel: steer up and down, letters trail through the bends --------
  winding: {
    name: 'winding', len: 58, exitY: 0, mirror: true,
    zones: [[-4, -16, 62, 16]],
    carves: tunnel([[-4, 0, R], [7, 0, 6], [15, 4, 5.2], [23, -3.5, 5], [31, 4, 5], [39, -3.5, 5.2], [47, 1.5, 5.6], [53, 0, 6.2], [62, 0, R]]),
    blobs: [column(27, 6.4, -1, 1.0), column(35, -6.6, 1, 1.0)],
    rail: [[0, 0], [58, 0]],
  },
  // ---- a tall gallery of pillars from floor and ceiling: weave between them -------
  pillars: {
    name: 'pillars', len: 54, exitY: 0, mirror: true,
    zones: [[-4, -16, 58, 16]],
    carves: [[-4, 0, 7, 0, R, 10], [7, 0, 47, 0, 10, 10], [47, 0, 58, 0, 10, R]],
    blobs: [column(14, 0.5, -1, 1.9), column(24, -0.5, 1, 1.9), column(34, 1.0, -1, 1.9), column(43, -1.5, 1, 1.9)],
    rail: [[0, 0], [54, 0]],
    limpets: [[19, 0, 0, -1], [39, 0, 0, 1]],
  },
  // ---- the corridor turns UP a shaft, then levels out ----------------------------
  climb: {
    name: 'climb', len: 36, exitY: 26, quiet: true,
    zones: [[-4, -16, 40, 42]],
    carves: tunnel([[-4, 0, R], [8, 0, R], [12.5, 5, 5.6], [13, 21, 5.6], [18, 26, R], [40, 26, R]]),
    blobs: [[22, 10, 16.2, 12, 1.5, 1.0]],      // a ledge sticking into the shaft
    rail: [[0, 0], [9, 0], [12.5, 5], [13, 21], [18, 26], [36, 26]],
    limpets: [[13, 9, -1, 0], [13, 16, 1, 0]],
  },
  // ---- ...and DOWN a shaft ----------------------------------------------------------
  descent: {
    name: 'descent', len: 36, exitY: -26, quiet: true,
    zones: [[-4, -42, 40, 16]],
    carves: tunnel([[-4, 0, R], [8, 0, R], [12.5, -5, 5.6], [13, -21, 5.6], [18, -26, R], [40, -26, R]]),
    blobs: [[4, -12, 9.8, -14, 1.5, 1.0]],
    rail: [[0, 0], [9, 0], [12.5, -5], [13, -21], [18, -26], [36, -26]],
    limpets: [[13, -9, 1, 0], [13, -16, -1, 0]],
  },
  // ---- a fork with a DEAD END: the camera waits; pick wrong and you back out -------
  // The two branches look alike from the fork. The bottom one is a pocket with
  // bonus crystals and a turret at the end; only the top one goes through.
  fork: {
    name: 'fork', len: 62, exitY: 0, mirror: true,
    zones: [[-4, -16, 66, 16]],
    carves: [
      ...tunnel([[-4, 0, R], [10, 0, R], [18, 7, 4.3], [44, 7, 4.3], [53, 0, 6], [66, 0, R]]),   // through
      ...tunnel([[10, 0, R], [18, -7, 4.3], [36, -7, 4.3]]),                                      // dead end
    ],
    rail: [[0, 0], [62, 0]],
    pace: { from: 17, to: 32, release: 43, trap: [12.5, -14, 40, -2.6] },
    route: [[10, 1.5], [18, 7], [30, 7], [42, 7], [50, 2.5]],
    gems: [[28, -7], [31, -7], [34, -7]],
    limpets: [[33, -7, 1, 0], [25, -7, 0, 1], [30, 7, 0, 1]],
  },
  // ---- the tunnel pinches to a slot just wider than the ship -----------------------
  pinch: {
    name: 'pinch', len: 44, exitY: 0, mirror: true,
    zones: [[-4, -16, 48, 16]],
    carves: tunnel([[-4, 0, R], [10, 0, 6], [17, 3, 2.7], [27, 3, 2.7], [34, 0, 6], [48, 0, R]]),
    rail: [[0, 0], [44, 0]],
    gems: [[20, 3], [24, 3]],
  },
  // ---- bunkers: turrets dug into the floor and ceiling. Missiles only. ------------
  // Two pits in the floor (tier-1 missiles reach them) and two pockets in the
  // ceiling (tier-2). The turrets shoot up out of their holes, so a ship
  // without missiles has to dodge through.
  bunkers: {
    name: 'bunkers', len: 58, exitY: 0,
    zones: [[-4, -16, 62, 16]],
    carves: [
      ...tunnel([[-4, 0, R], [8, 0, 6], [50, 0, 6], [62, 0, R]]),
      [15, -5, 15, -9.4, 1.35, 1.35], [33, -5, 33, -9.4, 1.35, 1.35],      // floor pits
      [24, 5, 24, 9.4, 1.35, 1.35], [42, 5, 42, 9.4, 1.35, 1.35],          // ceiling pockets
    ],
    rail: [[0, 0], [58, 0]],
    hidden: [[15, -7, 0, -1], [33, -7, 0, -1], [24, 7, 0, 1], [42, 7, 0, 1]],
  },
  // ---- a big cavern hall: stalactites, a floating island, turrets ------------------
  chamber: {
    name: 'chamber', len: 60, exitY: 0, mirror: true,
    zones: [[-4, -16, 64, 16]],
    carves: [[-4, 0, 9, 0, R, 10.5], [9, 0, 51, 0, 10.5, 10.5], [51, 0, 64, 0, 10.5, R]],
    blobs: [column(15, 5.5, -1, 1.4), column(23, -5, 1, 1.7), [33, 1.2, 38, -0.8, 2.2, 1.8], column(45, 5, -1, 1.3), column(50, -6, 1, 1.5)],
    rail: [[0, 0], [60, 0]],
    limpets: [[19, 0, 0, -1], [40, 0, 0, 1]],
    gems: [[35.5, 4.2], [35.5, -4.2]],
  },
};

/** One sector's cave style and which pieces its caves are built from. */
export interface CaveStyle {
  /** Rock colour, and the colour of the veins that glow in it. */
  rock: number;
  glow: number;
  /** Enclosed caves get a rock back wall (no sky); open reefs show space behind. */
  enclosed: boolean;
  /** Living tissue instead of rock: folds, breathing walls, polyps (Materials.ts caveFlesh). */
  living?: boolean;
  /** Volcanic: lava in the cracks and falling down the back wall, erupting cones, sandworms. */
  molten?: boolean;
  pool: string[];
  /** Pieces flown (after the mouth) before the cave may end, however fast the word was built. */
  length: number;
}
