import { query } from "./_generated/server";
import { requireUserId } from "./helpers";
import { gunLabel } from "./util";

/** A charging gun, ready to book and labelled the way the booking UI shows it. */
export type PickerStation = {
  _id: string;
  name: string;
  gun: string | null;
  location: string | null;
  status: string;
  freeGuns: number;
  totalGuns: number;
};

/**
 * Station picker: every station with its charging guns, physical location,
 * and live free-gun count. Used by the booking screen so a driver can pick
 * the exact gun before choosing a slot window.
 */
export const stations = query({
  args: {},
  handler: async (ctx) => {
    await requireUserId(ctx);
    const all = await ctx.db.query("chargingStations").collect();
    // Group by station so the booking UI can offer one entry per physical
    // location; every gun underneath is rendered as an option.
    const grouped = new Map<
      string,
      { station: PickerStation; guns: { _id: string; label: string; status: string }[] }
    >();
    for (const s of all) {
      const key = s.name ?? String(s._id);
      if (!grouped.has(key)) {
        grouped.set(key, {
          station: {
            _id: s._id,
            name: s.name ?? key,
            gun: s.gun ?? null,
            location: s.location ?? null,
            status: s.status,
            freeGuns: 0,
            totalGuns: 0,
          },
          guns: [],
        });
      }
      const group = grouped.get(key)!;
      group.station.totalGuns += 1;
      if (s.status === "available") group.station.freeGuns += 1;
      group.guns.push({
        _id: s._id,
        label: gunLabel(s),
        status: s.status,
      });
    }
    return Array.from(grouped.values());
  },
});
