export interface Zone { id: string; name: string; /** [south, west, north, east] */ bbox: readonly [number, number, number, number] }
export const MAX_AREA_SQ_DEG = 400;
export const ZONES: readonly Zone[] = [
  { id: "gulf_finland", name: "Gulf of Finland", bbox: [58.5, 20, 60.7, 30.5] },
  { id: "south_baltic", name: "South Baltic", bbox: [53.5, 10, 58.5, 21] },
  { id: "sea_of_japan", name: "Sea of Japan", bbox: [38, 130, 44, 142] },
  { id: "malacca", name: "Malacca and Singapore", bbox: [0, 99, 6, 106] },
  { id: "uae_gulf", name: "UAE Gulf", bbox: [24, 51, 27, 57] },
  { id: "red_sea_s", name: "Red Sea south and Gulf of Aden", bbox: [11, 40, 21, 50] },
  { id: "red_sea_n", name: "Red Sea north", bbox: [20, 33, 30, 40] },
];
export const area = ({ bbox: [s, w, n, e] }: Zone): number => (n - s) * (e - w);
