### TEML changes in after.teml.yaml

**Slices:** 1 added, 3 changed, 1 removed

- **Added** `CheckIn` (Planned): screen FrontDesk → command `CheckIn` → events `GuestCheckedIn`
- **Changed** `BookRoom` (Completed)
  - status: InDev → Completed
  - trigger: screen RoomSearch → screen Kiosk
  - events added: `RoomHeld`
  - event `RoomBooked`: props added `nights` (int); changed type `roomNumber` s → int
  - view update `Rooms`: properties added `floor`
- **Changed** `CancelByPhone` (Declined)
  - status: Planned → Declined
  - why declined: Guests cancel online.
- **Changed** `BrowseRooms` (Completed)
  - read by added: screen Kiosk
- **Removed** `ArchiveBooking`

The slices' order on the timeline changed.

**Other sections:**

- screens: added `Kiosk`
- views: changed `Rooms`
  - `Rooms`: props added `floor` (int)
