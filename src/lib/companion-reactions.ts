export interface TapMemory {
  count: number;
  at: number;
}
export function advanceTap(previous: TapMemory | null, now: number): TapMemory {
  return {
    count: previous && now >= previous.at && now - previous.at <= 900 ? previous.count + 1 : 1,
    at: now,
  };
}
