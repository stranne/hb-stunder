import type { TFunction } from "i18next";
import type { GroupActivityBooking } from "../../bookings/model/bookings";

/** Describes a queued booking by the customer's position and the queue length, as far as known. */
export function waitingListBookingLabel(
  t: TFunction,
  booking: GroupActivityBooking,
  total: number | undefined,
) {
  const position = booking.waitingListBooking?.waitingListPosition;

  if (!position) {
    return total === undefined
      ? t("schedule.availability.waitingListBooked")
      : t("schedule.availability.waitingListBookedSummary", { count: total });
  }

  // Bookings and the schedule load separately, so the queue length can briefly trail the position.
  return total !== undefined && total >= position
    ? t("schedule.availability.waitingListPositionOfTotal", { position, total })
    : t("schedule.availability.waitingListPosition", { position });
}
