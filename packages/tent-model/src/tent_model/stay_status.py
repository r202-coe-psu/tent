"""Stay-status sets shared by the API and the sync worker (CR-283)."""

from __future__ import annotations

# Hold: stays that take a real place, `capacity - Hold` = places left. Public
# `pre_registered` people are not in it (they are only in the Forecast). Not the
# duplicate-CID `HOLD_STATUSES` of the partner booking code, which includes them.
HOLD_OCCUPANCY_STATUSES: tuple[str, ...] = (
    "reserved",
    "kiosk_registered",
    "arriving",
    "active",
    "room_confirmed",
    "temporary_leave",
)

# Not reported in yet: still cancellable by the partner. EXT-008 births `reserved` since
# CR-283; bookings written before it stay `pre_registered`.
AWAITING_REPORT_IN_STATUSES: tuple[str, ...] = ("pre_registered", "reserved")
