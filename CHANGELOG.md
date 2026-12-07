# Changelog (Michael Livingston additions, opt-in per aircraft)

- ALT knob and sync write the altitude bug (slot 1) only, never the hold target; sync rounds to 10 ft (G5 Guide 3.2.5.1).
- ALT reference on the info bar comes from the hold slot (slot 2), not the altitude bug (G5 Guide 3.2.5.2.3).
- ALTS is shown only when the aircraft's code has armed or started a capture, not whenever PIT/VS/IAS is active (G5 Guide 3.2.5.2.2).
