import {
    EventBus,
    IndexedEventType,
    SimVarPublisher,
    SimVarPublisherEntry,
    SimVarValueType,
} from '@microsoft/msfs-sdk'

/**
 * SimVar events not covered by the SDK's built-in publishers.
 * Topics are added incrementally as components migrate to the EventBus.
 */
export interface G5CustomEvents {
    /** Whether GPS drives NAV1. */
    gps_drives_nav1: boolean
    /** Ground track angle, degrees magnetic. */
    track_angle_magnetic: number
    /** Selected course/OBS for NAV1, in degrees. */
    nav1_obs: number
    /** Autopilot selected altitude, in feet. */
    ap_altitude_selected: number
    /** Autopilot selected vertical speed, in feet per minute. */
    ap_vs_selected: number
    /** Ground speed, in knots. */
    ground_speed: number
    /** Whether the airframe is equipped with a flight director, set per aircraft in `attached_objects.cfg`. */
    fd_installed: boolean
    /** Whether the flight director is active. */
    flight_director_is_active: boolean
    /** Flight director pitch command, in degrees. Positive values command upward pitch. */
    flight_director_pitch: number
    /** Flight director bank command, in degrees. Positive values command rightward bank. */
    flight_director_bank: number
    /** Autopilot max bank angle, in degrees. */
    ap_max_bank_value: number
    /** Autopilot selected heading, in degrees. */
    ap_heading_selected: number
    /** Number of engines installed on the aircraft (static per airframe). */
    number_of_engines: number
    /** Autopilot selected navigation source (1=NAV1, 2=NAV2, 0=GPS). */
    nav_selected: number
    /** Whether autopilot flight-level-change mode is active. */
    ap_flc_active: boolean
    /** Whether autopilot Mach hold is active. */
    ap_mach_hold: boolean
    /** Whether the autopilot managed speed reference is in Mach. */
    ap_managed_speed_in_mach: boolean
    /** Autopilot selected Mach reference. */
    ap_mach_selected: number
    /** Autopilot selected airspeed reference, in knots. */
    ap_ias_selected: number
    /** Whether GPSS (GPS Steering) mode is enabled. */
    gpss_enabled: boolean
    /** Whether the autopilot master is engaged. */
    ap_master: boolean
    /** Whether the yaw damper is engaged. */
    ap_yaw_damper: boolean
    /** Whether the autopilot is in pitch hold mode. */
    ap_pitch_hold: boolean
    /** Whether autopilot altitude hold is active. */
    ap_altitude_hold: boolean
    /** Whether autopilot altitude capture is armed. */
    ap_altitude_arm: boolean
    /** Whether autopilot vertical speed hold is active. */
    ap_vs_hold: boolean
    /** Whether the autopilot is tracking a glideslope/glidepath. */
    ap_glideslope_active: boolean
    /** Whether glideslope/glidepath capture is armed. */
    ap_glideslope_arm: boolean
    /** Whether autopilot heading hold is active. */
    ap_heading_hold: boolean
    /** Whether the autopilot is coupled to the navigation source. */
    ap_nav_hold: boolean
    /** Whether autopilot backcourse mode is active. */
    ap_backcourse_hold: boolean
    /** Whether autopilot wings-level mode is active. */
    ap_wing_leveler: boolean
    /** Whether autopilot bank (roll) hold is active. */
    ap_bank_hold: boolean
    /** Whether the airspeed reference is displayed in Mach. */
    ap_airspeed_in_mach: boolean
    // Added by Michael Livingston
    // Purpose: Per-aircraft opt-in flag for the GFC 500 style autopilot extensions. The aircraft's cockpit code sets L:AS5_EXT_AP to 1.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2 (autopilot operation)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    ext_ap: boolean
    // Added by Michael Livingston
    // Purpose: The altitude hold target lives in its own slot (slot 2) so the bug and the hold reference can differ.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.2.3 (ALT hold)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    ap_altitude_hold_ref: number
    // Added by Michael Livingston
    // Purpose: The aircraft's own code arms and runs the selected altitude capture; the G5 shows ALTS only when it says so.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.2.2 (ALTS)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    ext_alts_armed: boolean
    ext_alts_capture: boolean
    // Added by Michael Livingston
    // Purpose: Modes the sim autopilot cannot report: our own IAS mode and its speed reference, LVL / LVL, and CWS (control wheel steering).
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.1.7 (CWS), §3.2.5.3.9 (LVL), §3.2.5.3 (IAS)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    ext_ias: boolean
    ext_ias_ref: number
    ext_lvl: boolean
    ext_cws: boolean
    // Added by Michael Livingston
    // Purpose: TRIM UP / TRIM DOWN prompt over the pitch scale (0 none, 1 up, 2 down) for aircraft with no pitch trim servo.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.3.1 (trim prompt)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    ext_trim_prompt: number
    // Added by Michael Livingston
    // Purpose: AP disconnect annunciation: flashing yellow AP for 3 s (manual) or flashing red AP (automatic).
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.3.2
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    ext_disc: number
    // Added by Michael Livingston
    // Purpose: State of the library autopilot, written as L:vars by the G5 that runs it (Index 1) so that both G5s can show the same modes.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.1 (AFCS overview), §3.2 (modes)
    // Notes: Opt-in per aircraft (autopilot flag ap=1); default behaviour unchanged.
    ext_ap_lib: boolean
    ap_lib_lat: number
    ap_lib_lat_armed: number
    ap_lib_vert: number
    ap_lib_vert_armed: number
    ap_lib_appr_armed: number
    ap_lib_alt_armed: number
    ap_lib_cap_armed: boolean
    ap_lib_alt_ref: number
    ap_lib_vs_ref: number
    ap_lib_ias_ref: number
}

/** Root topics of indexed G5 events. Only their index-suffixed variants are published. */
interface G5CustomIndexedEventRoots {
    /** Light emitted by the backlight in Auto, computed by the cockpit model from ambient light, from 0 to 1. */
    g5_backlight_auto_level: number
}

/** Indexed G5 events, suffixed with the instrument index (e.g. `g5_backlight_auto_level_1`). */
export type G5CustomIndexedEvents = {
    [Topic in keyof G5CustomIndexedEventRoots as IndexedEventType<Topic>]: G5CustomIndexedEventRoots[Topic]
}

const negate = (value: number): number => -value

const invert = (value: number): boolean => !value

/**
 * SimVar definitions for the G5 custom publisher.
 */
const G5_CUSTOM_SIMVARS = new Map<
    keyof (G5CustomEvents & G5CustomIndexedEventRoots),
    SimVarPublisherEntry<any>
>([
    ['gps_drives_nav1', { name: 'GPS DRIVES NAV1', type: SimVarValueType.Bool }],
    ['track_angle_magnetic', { name: 'GPS GROUND MAGNETIC TRACK', type: SimVarValueType.Degree }],
    ['nav1_obs', { name: 'NAV OBS:1', type: SimVarValueType.Degree }],
    ['ap_altitude_selected', { name: 'AUTOPILOT ALTITUDE LOCK VAR', type: SimVarValueType.Feet }],
    ['ap_vs_selected', { name: 'AUTOPILOT VERTICAL HOLD VAR', type: SimVarValueType.FPM }],
    ['ground_speed', { name: 'GROUND VELOCITY', type: SimVarValueType.Knots }],
    ['fd_installed', { name: 'L:AS5_NO_FLIGHT_DIRECTOR', type: SimVarValueType.Bool, map: invert }],
    [
        'flight_director_is_active',
        { name: 'AUTOPILOT FLIGHT DIRECTOR ACTIVE', type: SimVarValueType.Bool },
    ],
    [
        'flight_director_pitch',
        { name: 'AUTOPILOT FLIGHT DIRECTOR PITCH', type: SimVarValueType.Degree, map: negate },
    ],
    [
        'flight_director_bank',
        { name: 'AUTOPILOT FLIGHT DIRECTOR BANK', type: SimVarValueType.Degree, map: negate },
    ],
    ['ap_max_bank_value', { name: 'AUTOPILOT MAX BANK', type: SimVarValueType.Degree }],
    ['ap_heading_selected', { name: 'AUTOPILOT HEADING LOCK DIR:1', type: SimVarValueType.Degree }],
    ['number_of_engines', { name: 'NUMBER OF ENGINES', type: SimVarValueType.Number }],
    ['nav_selected', { name: 'AUTOPILOT NAV SELECTED', type: SimVarValueType.Number }],
    ['ap_flc_active', { name: 'AUTOPILOT FLIGHT LEVEL CHANGE', type: SimVarValueType.Bool }],
    ['ap_mach_hold', { name: 'AUTOPILOT MACH HOLD', type: SimVarValueType.Bool }],
    [
        'ap_managed_speed_in_mach',
        { name: 'AUTOPILOT MANAGED SPEED IN MACH', type: SimVarValueType.Bool },
    ],
    ['ap_mach_selected', { name: 'AUTOPILOT MACH HOLD VAR', type: SimVarValueType.Mach }],
    ['ap_ias_selected', { name: 'AUTOPILOT AIRSPEED HOLD VAR', type: SimVarValueType.Knots }],
    ['gpss_enabled', { name: 'L:AS5_GPSS_ENABLED', type: SimVarValueType.Bool }],
    ['ap_master', { name: 'AUTOPILOT MASTER', type: SimVarValueType.Bool }],
    ['ap_yaw_damper', { name: 'AUTOPILOT YAW DAMPER', type: SimVarValueType.Bool }],
    ['ap_pitch_hold', { name: 'AUTOPILOT PITCH HOLD', type: SimVarValueType.Bool }],
    ['ap_altitude_hold', { name: 'AUTOPILOT ALTITUDE LOCK', type: SimVarValueType.Bool }],
    ['ap_altitude_arm', { name: 'AUTOPILOT ALTITUDE ARM', type: SimVarValueType.Bool }],
    ['ap_vs_hold', { name: 'AUTOPILOT VERTICAL HOLD', type: SimVarValueType.Bool }],
    ['ap_glideslope_active', { name: 'AUTOPILOT GLIDESLOPE ACTIVE', type: SimVarValueType.Bool }],
    ['ap_glideslope_arm', { name: 'AUTOPILOT GLIDESLOPE ARM', type: SimVarValueType.Bool }],
    ['ap_heading_hold', { name: 'AUTOPILOT HEADING LOCK', type: SimVarValueType.Bool }],
    ['ap_nav_hold', { name: 'AUTOPILOT NAV1 LOCK', type: SimVarValueType.Bool }],
    ['ap_backcourse_hold', { name: 'AUTOPILOT BACKCOURSE HOLD', type: SimVarValueType.Bool }],
    ['ap_wing_leveler', { name: 'AUTOPILOT WING LEVELER', type: SimVarValueType.Bool }],
    ['ap_bank_hold', { name: 'AUTOPILOT BANK HOLD', type: SimVarValueType.Bool }],
    ['ap_airspeed_in_mach', { name: 'L:XMLVAR_AirSpeedIsInMach', type: SimVarValueType.Bool }],
    ['ext_ap', { name: 'L:AS5_EXT_AP', type: SimVarValueType.Bool }],
    ['ap_altitude_hold_ref', { name: 'AUTOPILOT ALTITUDE LOCK VAR:2', type: SimVarValueType.Feet }],
    ['ext_alts_armed', { name: 'L:AS5_EXT_AP_ALTS_ARMED', type: SimVarValueType.Bool }],
    ['ext_alts_capture', { name: 'L:AS5_EXT_AP_ALTS_CAPTURE', type: SimVarValueType.Bool }],
    ['ext_ias', { name: 'L:AS5_EXT_AP_IAS', type: SimVarValueType.Bool }],
    // Added by Michael Livingston
    // Purpose: The aircraft writes the IAS reference as a plain number of knots; reading it as Knots made the sim convert it
    //          from metres per second (140 kt showed as 272).
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.3.9 (IAS mode reference)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    ['ext_ias_ref', { name: 'L:AS5_EXT_AP_IAS_REF', type: SimVarValueType.Number }],
    ['ext_lvl', { name: 'L:AS5_EXT_AP_LVL', type: SimVarValueType.Bool }],
    ['ext_cws', { name: 'L:AS5_EXT_AP_CWS', type: SimVarValueType.Bool }],
    ['ext_trim_prompt', { name: 'L:AS5_EXT_AP_TRIM_PROMPT', type: SimVarValueType.Number }],
    ['ext_disc', { name: 'L:AS5_EXT_AP_DISC', type: SimVarValueType.Number }],
    // Added by Michael Livingston
    // Purpose: L:vars carrying the library autopilot's state to both G5s.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.1 (AFCS overview), §3.2 (modes)
    // Notes: Opt-in per aircraft (autopilot flag ap=1); default behaviour unchanged.
    ['ext_ap_lib', { name: 'L:AS5_AP_LIB', type: SimVarValueType.Bool }],
    ['ap_lib_lat', { name: 'L:AS5_AP_LAT', type: SimVarValueType.Number }],
    ['ap_lib_lat_armed', { name: 'L:AS5_AP_LAT_ARM', type: SimVarValueType.Number }],
    ['ap_lib_vert', { name: 'L:AS5_AP_VERT', type: SimVarValueType.Number }],
    ['ap_lib_vert_armed', { name: 'L:AS5_AP_VERT_ARM', type: SimVarValueType.Number }],
    ['ap_lib_appr_armed', { name: 'L:AS5_AP_APPR_ARM', type: SimVarValueType.Number }],
    ['ap_lib_alt_armed', { name: 'L:AS5_AP_ALT_ARM', type: SimVarValueType.Number }],
    ['ap_lib_cap_armed', { name: 'L:AS5_AP_CAP_ARM', type: SimVarValueType.Bool }],
    ['ap_lib_alt_ref', { name: 'L:AS5_AP_ALT_REF', type: SimVarValueType.Number }],
    ['ap_lib_vs_ref', { name: 'L:AS5_AP_VS_REF', type: SimVarValueType.Number }],
    ['ap_lib_ias_ref', { name: 'L:AS5_AP_IAS_REF', type: SimVarValueType.Number }],
    [
        'g5_backlight_auto_level',
        {
            name: 'L:AS5_#index#_Backlight_Auto_Level',
            type: SimVarValueType.Number,
            indexed: true,
            defaultIndex: null,
        },
    ],
])

/**
 * A publisher for G5-specific SimVars not covered by the built-in SDK publishers.
 */
export class G5CustomPublisher extends SimVarPublisher<
    G5CustomEvents & G5CustomIndexedEvents,
    G5CustomIndexedEventRoots
> {
    constructor(bus: EventBus) {
        super(G5_CUSTOM_SIMVARS, bus)
    }
}
