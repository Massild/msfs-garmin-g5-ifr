# Changelog (Michael Livingston additions, opt-in per aircraft)

- ALT knob and sync write the altitude bug (slot 1) only, never the hold target; sync rounds to 10 ft (G5 Guide 3.2.5.1).
- ALT reference on the info bar comes from the hold slot (slot 2), not the altitude bug (G5 Guide 3.2.5.2.3).
- ALTS is shown only when the aircraft's code has armed or started a capture, not whenever PIT/VS/IAS is active (G5 Guide 3.2.5.2.2).
- Shows our own IAS mode with its speed reference, LVL / LVL, and a white CW instead of green AP during CWS, read from L:AS5_EXT_AP_* (G5 Guide 3.1.7, 3.2.5.3.9).
- Added opt-in TRIM UP / TRIM DOWN prompt over the pitch scale (L:AS5_EXT_AP_TRIM_PROMPT), G5 Pilot's Guide 3.3.1.
- Added opt-in AP disconnect annunciation: flashing yellow AP (manual) or flashing red AP (automatic), L:AS5_EXT_AP_DISC, G5 Pilot's Guide 3.2.3.2.
- Added opt-in switch that stops GPSS rewriting the heading bug every frame (L:AS5_EXT_AP), G5 Pilot's Guide 3.2.1.
- Added opt-in inHg baro default (gauge URL ext=1 or L:AS5_EXT_AP), G5 Pilot's Guide 2.3.
- Added opt-in hiding of the DIST NM box when Nav1/Nav2 is the source, G5 Pilot's Guide 3.2.2.
- Altitude knob snaps the bug to the next / previous hundred on the first click, then steps 100 ft (G5 Guide 3.2.5.1).
- Fix: IAS reference read as a plain number (it showed 272 at 140 kt) (G5 Guide 3.2.5.3.9).
- Altitude capture flown in VS by the aircraft is shown as the capture, not VS (G5 Guide 3.2.5.2.2).
- Opt-in (&ap=1 or L:AS5_AP_REQ): G5 Index=1 runs the Garmin GFC 500 autopilot from the Garmin avionics library; Index=2 only displays (G5 Guide 3.1).
- Opt-in (&ap=1): the FMA, ALT/VS/IAS references, CW and disconnect flashes follow the library autopilot's state (G5 Guide 3.2).
