// Added by Michael Livingston
// Purpose: Run the Garmin autopilot from the Garmin avionics library (GarminAutopilot, GarminAPConfig, GarminAPStateManager)
//          inside the G5, for an aircraft whose sim autopilot only follows the flight director (systems.cfg
//          use_no_default_pitch / use_no_default_bank = 1). On a real GFC 500 the G5 is the flight computer.
//          Only the G5 with Index=1 runs it; Index=2 reads the state back from L:vars.
// Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.1 (AFCS overview), §3.1.7 (CWS), §3.2 (modes)
// Notes: Opt-in per aircraft (&ap=1 on the htmlgauge line, or L:AS5_AP_REQ = 1); default behaviour unchanged.

import {
    GarminAPConfig,
    GarminAPConfigInterface,
    GarminAPStateManager,
    GarminAutopilot,
} from '@microsoft/msfs-garminsdk'
import {
    Accessible,
    APGpsSteerDirectorSteerCommand,
    APLateralModes,
    APVerticalModes,
    AutopilotInstrument,
    EventBus,
    FlightPlanner,
    GameStateProvider,
    MathUtils,
    NavSourceId,
    NavSourceType,
    SimVarValueType,
    Wait,
} from '@microsoft/msfs-sdk'

import { NavSource } from '../common/Nav'

/** A press shorter than this is a disconnect; held longer it is control wheel steering (guide 3.1.7, Table 3-2). */
export const CWS_HOLD_SECONDS = 0.5
/** Duration of the flashing yellow / red AP annunciation after a disconnect (guide 3.2.3.2). */
const DISCONNECT_FLASH_SECONDS = 3
/** A master-off within this time of the cockpit's "manual disconnect" stamp counts as a pilot disconnect. */
const MANUAL_WINDOW_SECONDS = 0.6
/** Maximum change of the ALT hold reference from the altitude captured when ALT engaged (guide 3.2.5.2.3). */
const ALT_REF_MAX_OFFSET_FT = 200
const ALT_REF_STEP_FT = 10

const NULL_STEER: APGpsSteerDirectorSteerCommand = {
    isValid: false,
    isHeading: false,
    courseToSteer: 0,
    trackRadius: Math.PI / 2,
    dtk: 0,
    xtk: 0,
    tae: 0,
}

const num = (name: string): number => SimVar.GetSimVarValue(name, SimVarValueType.Number) as number

/** Adjustments that a sim-side cockpit asks the G5 for, by L:var (all generic, nothing Glasair specific). */
export const ExtApVars = {
    request: 'L:AS5_AP_REQ',
    beat: 'L:AS5_AP_BEAT',
    wheel: 'L:AS5_AP_WHEEL',
    cwsButton: 'L:AS5_AP_CWS_BTN',
    manualStamp: 'L:AS5_EXT_AP_MAN_T',
    cws: 'L:AS5_EXT_AP_CWS',
    disc: 'L:AS5_EXT_AP_DISC',
    discSound: 'L:AS5_EXT_AP_DISC_SND',
    gpsMagnetic: 'L:AS5_AP_GPS_MAG',
} as const

interface SavedModes {
    lateral: number
    vertical: number
}

/** The autopilot of {@link ExtAutopilotHost}: a GarminAutopilot with the GFC 500 wheel and CWS behaviour added. */
export class ExtGarminAutopilot extends GarminAutopilot {
    private altAnchor = 0
    private lastVertical: number = APVerticalModes.NONE

    /** Called every frame. Tracks the altitude captured when ALT engages, the limit for the UP/DN wheel. */
    trackAltitudeAnchor(): void {
        const vertical = this.apValues.verticalActive.get()
        if (vertical === APVerticalModes.ALT && this.lastVertical !== APVerticalModes.ALT) {
            this.altAnchor = this.apValues.capturedAltitude.get()
        }
        this.lastVertical = vertical
    }

    /**
     * The mode that is active now, for the UP/DN wheel.
     * @returns The active vertical mode.
     */
    get activeVertical(): number {
        return this.apValues.verticalActive.get()
    }

    /**
     * UP/DN wheel in ALT: moves the hold reference by 10 ft a click, at most 200 ft from the altitude captured.
     * @param clicks Positive for UP.
     */
    wheelAltitude(clicks: number): void {
        const ref = this.apValues.capturedAltitude.get() + clicks * ALT_REF_STEP_FT
        this._apValues.capturedAltitude.set(
            MathUtils.clamp(
                ref,
                this.altAnchor - ALT_REF_MAX_OFFSET_FT,
                this.altAnchor + ALT_REF_MAX_OFFSET_FT
            )
        )
    }

    /** Armed modes, for the L:var mirror. */
    fmaSnapshot(): { approachArmed: number; altitudeArmed: number; captureArmed: boolean } {
        return {
            approachArmed: this.verticalApproachArmed,
            altitudeArmed: this.verticalAltitudeArmed,
            captureArmed: this.altCapArmed,
        }
    }

    /** ALT key: hold the current altitude, to the nearest 10 ft. */
    holdCurrentAltitude(): void {
        this.setAltHold()
    }

    /**
     * Releases control wheel steering: the modes that were active get new references from the attitude flown.
     * @param saved The modes that were active when CWS began.
     */
    resyncModes(saved: SavedModes): void {
        const vsNow = Math.round(num('VERTICAL SPEED') / 100) * 100
        const iasNow = Math.round(num('AIRSPEED INDICATED'))

        switch (saved.vertical) {
            case APVerticalModes.PITCH:
            case APVerticalModes.LEVEL:
                this.verticalModes.get(saved.vertical)?.deactivate()
                this.verticalPressed({ mode: saved.vertical, set: true })
                break
            case APVerticalModes.VS:
            case APVerticalModes.CAP:
                this.verticalModes.get(saved.vertical)?.deactivate()
                SimVar.SetSimVarValue('AUTOPILOT VERTICAL HOLD VAR:1', SimVarValueType.FPM, vsNow)
                this.verticalPressed({ mode: APVerticalModes.VS, set: true })
                break
            case APVerticalModes.FLC:
                this.verticalModes.get(saved.vertical)?.deactivate()
                SimVar.SetSimVarValue(
                    'AUTOPILOT AIRSPEED HOLD VAR:1',
                    SimVarValueType.Knots,
                    iasNow
                )
                this.verticalPressed({ mode: APVerticalModes.FLC, set: true })
                break
            case APVerticalModes.ALT:
                this.setAltHold()
                break
            default:
                break
        }

        if (saved.lateral === APLateralModes.ROLL || saved.lateral === APLateralModes.LEVEL) {
            this.lateralModes.get(saved.lateral)?.deactivate()
            this.lateralPressed({ mode: saved.lateral, set: true })
        }
    }
}

/**
 * Owns the library autopilot and its private event bus. The library is written for full avionics stacks, so it gets a bus
 * of its own: the G5's bus already carries topics with the same names but different signs (flight director pitch / bank).
 */
export class ExtAutopilotHost {
    private readonly apBus = new EventBus()
    private readonly apInstrument = new AutopilotInstrument(this.apBus)
    private readonly steer: { value: APGpsSteerDirectorSteerCommand } = { value: NULL_STEER }
    private readonly steerAccessible: Accessible<Readonly<APGpsSteerDirectorSteerCommand>> = {
        get: () => this.steer.value,
    }

    private autopilot?: ExtGarminAutopilot
    private started = false
    private beat = 0

    private lastWheel = NaN
    private buttonDown = false
    private buttonArmed = false
    private buttonStamp = 0
    private cwsActive = false
    private cwsSaved: SavedModes = { lateral: 0, vertical: 0 }
    private silentMasterOff = false
    private discUntil = 0
    private previousMaster = false
    private lastManualStamp = 0

    private readonly published = new Map<string, number>()

    constructor(
        private readonly flightPlanner: FlightPlanner,
        private readonly activeNavSource: () => NavSource
    ) {}

    get isRunning(): boolean {
        return this.started
    }

    start(): void {
        if (this.started) return
        this.started = true

        const config: GarminAPConfigInterface = new GarminAPConfig(this.apBus, {
            cdiId: 'g5',
            defaultPitchRate: 5,
            defaultBankRate: 10,
            lnavOptions: { steerCommand: this.steerAccessible },
        })

        this.autopilot = new ExtGarminAutopilot(
            this.apBus,
            this.flightPlanner,
            config,
            new GarminAPStateManager(this.apBus, config),
            { altSelectOptions: { transformSetToIncDec: false } }
        )

        this.apInstrument.init()
        this.apInstrument.simVarPublisher.startPublish()

        this.previousMaster = SimVar.GetSimVarValue('AUTOPILOT MASTER', SimVarValueType.Bool) !== 0
        this.lastWheel = num(ExtApVars.wheel)
        this.lastManualStamp = num(ExtApVars.manualStamp)

        Wait.awaitSubscribable(
            GameStateProvider.get(),
            state => (state as unknown) === 'ingame',
            true
        )
            .then(() => {
                this.autopilot?.stateManager.initialize()
                this.autopilot?.setSelectedAltitudeInitialized(true)
            })
            .catch(e => console.error('ExtAutopilot init failed', e))

        SimVar.SetSimVarValue('L:AS5_AP_LIB', SimVarValueType.Bool, 1)
    }

    /** Called every frame while the G5 is powered. */
    update(): void {
        const ap = this.autopilot
        if (!this.started || !ap) return

        this.beat = (this.beat + 1) % 1000000
        SimVar.SetSimVarValue(ExtApVars.beat, SimVarValueType.Number, this.beat)

        this.apInstrument.onUpdate()
        this.publishNavEvents()
        this.updateSteerCommand()
        ap.update()
        ap.trackAltitudeAnchor()

        this.handleWheel(ap)
        this.handleMasterChange(ap)
        this.handleCws(ap)
        this.publishState(ap)
    }

    private now(): number {
        return num('E:SIMULATION TIME')
    }

    /**
     * Events that the library normally gets from NavProcessor and a CDI manager: nav sources, glideslope, approach.
     */
    private publishNavEvents(): void {
        const pub = this.apBus.getPublisher<{
            nav_glideslope_1: boolean
            nav_glideslope_2: boolean
            approach_available: boolean
            cdi_select: Readonly<NavSourceId>
        }>()
        pub.pub(
            'nav_glideslope_1',
            SimVar.GetSimVarValue('NAV HAS GLIDE SLOPE:1', SimVarValueType.Bool) !== 0
        )
        pub.pub(
            'nav_glideslope_2',
            SimVar.GetSimVarValue('NAV HAS GLIDE SLOPE:2', SimVarValueType.Bool) !== 0
        )
        pub.pub(
            'approach_available',
            SimVar.GetSimVarValue('GPS IS APPROACH ACTIVE', SimVarValueType.Bool) !== 0
        )

        const source = this.activeNavSource()
        const id: NavSourceId =
            source === NavSource.Nav2
                ? { type: NavSourceType.Nav, index: 2 }
                : source === NavSource.Nav1
                  ? { type: NavSourceType.Nav, index: 1 }
                  : { type: NavSourceType.Gps, index: 1 }
        pub.pub('cdi_select', id)
    }

    /**
     * The GPSS steering command, from the sim's GPS data (the GTN drives these).
     * Assumption, not checked in the sim: the GPS courses are true; if they turn out magnetic set L:AS5_AP_GPS_MAG to 1.
     */
    private updateSteerCommand(): void {
        const valid =
            SimVar.GetSimVarValue('GPS IS ACTIVE WAY POINT', SimVarValueType.Bool) !== 0 &&
            SimVar.GetSimVarValue('GPS DRIVES NAV1', SimVarValueType.Bool) !== 0
        if (!valid) {
            this.steer.value = NULL_STEER
            return
        }
        const magvar = num('MAGVAR')
        const toTrue = (deg: number): number =>
            num(ExtApVars.gpsMagnetic) > 0 ? MathUtils.normalizeAngleDeg(deg + magvar) : deg
        const dtk = toTrue(SimVar.GetSimVarValue('GPS WP DESIRED TRACK', SimVarValueType.Degree))
        const courseToSteer = toTrue(
            SimVar.GetSimVarValue('GPS COURSE TO STEER', SimVarValueType.Degree)
        )
        this.steer.value = {
            isValid: true,
            isHeading: false,
            courseToSteer,
            trackRadius: Math.PI / 2,
            dtk,
            xtk: SimVar.GetSimVarValue('GPS WP CROSS TRK', SimVarValueType.NM),
            tae: MathUtils.diffAngle(dtk, courseToSteer) * -1,
        }
    }

    /** UP/DN wheel (guide 3.2.5): PIT +/- 0.5 deg, VS +/- 100 fpm, IAS +/- 1 kt (DN = faster), ALT +/- 10 ft. */
    private handleWheel(ap: ExtGarminAutopilot): void {
        const wheel = num(ExtApVars.wheel)
        if (Number.isNaN(this.lastWheel)) this.lastWheel = wheel
        const clicks = wheel - this.lastWheel
        this.lastWheel = wheel
        if (clicks === 0) return

        switch (ap.activeVertical) {
            case APVerticalModes.ALT:
                ap.wheelAltitude(clicks)
                break
            case APVerticalModes.PITCH:
                for (let i = 0; i < Math.abs(clicks); i++) {
                    SimVar.SetSimVarValue(
                        clicks > 0 ? 'K:AP_PITCH_REF_INC_UP' : 'K:AP_PITCH_REF_INC_DN',
                        SimVarValueType.Number,
                        0
                    )
                }
                break
            case APVerticalModes.VS: {
                const vs = ap.apValues.selectedVerticalSpeed.get()
                SimVar.SetSimVarValue(
                    'AUTOPILOT VERTICAL HOLD VAR:1',
                    SimVarValueType.FPM,
                    Math.round(vs / 100) * 100 + clicks * 100
                )
                break
            }
            case APVerticalModes.FLC: {
                const ias = ap.apValues.selectedIas.get()
                SimVar.SetSimVarValue(
                    'AUTOPILOT AIRSPEED HOLD VAR:1',
                    SimVarValueType.Knots,
                    ias - clicks
                )
                break
            }
            default:
                break
        }
    }

    /** Autopilot master transitions: a disconnect flashes yellow (pilot) or red (automatic) for 3 s, with a tone. */
    private handleMasterChange(ap: ExtGarminAutopilot): void {
        const now = this.now()
        const master = ap.stateManager.apMasterOn.get()
        const stamp = num(ExtApVars.manualStamp)
        if (stamp !== this.lastManualStamp) this.lastManualStamp = stamp

        if (master !== this.previousMaster) {
            this.previousMaster = master
            if (master) {
                this.discUntil = 0
            } else if (this.silentMasterOff) {
                this.silentMasterOff = false
            } else {
                const manual = now - this.lastManualStamp < MANUAL_WINDOW_SECONDS
                this.discUntil = now + DISCONNECT_FLASH_SECONDS
                SimVar.SetSimVarValue(ExtApVars.disc, SimVarValueType.Number, manual ? 1 : 2)
                SimVar.SetSimVarValue(ExtApVars.discSound, SimVarValueType.Number, 1)
            }
        }

        if (this.discUntil > 0 && now > this.discUntil) {
            this.discUntil = 0
            SimVar.SetSimVarValue(ExtApVars.disc, SimVarValueType.Number, 0)
            SimVar.SetSimVarValue(ExtApVars.discSound, SimVarValueType.Number, 0)
        }
    }

    /** CWS / AP DISC button: tap = disconnect, hold = servos free (white CW), release = re-engage with new references. */
    private handleCws(ap: ExtGarminAutopilot): void {
        const now = this.now()
        const down = num(ExtApVars.cwsButton) > 0

        if (down && !this.buttonDown) {
            this.buttonStamp = now
            this.buttonArmed = ap.stateManager.apMasterOn.get() && !this.cwsActive
        }

        if (
            down &&
            this.buttonArmed &&
            !this.cwsActive &&
            now - this.buttonStamp > CWS_HOLD_SECONDS
        ) {
            this.enterCws(ap)
        }

        if (!down && this.buttonDown) {
            if (this.cwsActive) {
                this.exitCws(ap)
            } else if (this.buttonArmed && ap.stateManager.apMasterOn.get()) {
                SimVar.SetSimVarValue(ExtApVars.manualStamp, SimVarValueType.Number, now)
                this.lastManualStamp = now
                SimVar.SetSimVarValue('K:AUTOPILOT_OFF', SimVarValueType.Number, 0)
            }
            this.buttonArmed = false
        }
        this.buttonDown = down
    }

    private enterCws(ap: ExtGarminAutopilot): void {
        this.cwsSaved = {
            lateral: ap.apValues.lateralActive.get(),
            vertical: ap.apValues.verticalActive.get(),
        }
        this.cwsActive = true
        this.silentMasterOff = true
        SimVar.SetSimVarValue(ExtApVars.cws, SimVarValueType.Bool, 1)
        SimVar.SetSimVarValue('K:AUTOPILOT_OFF', SimVarValueType.Number, 0)
    }

    private exitCws(ap: ExtGarminAutopilot): void {
        ap.resyncModes(this.cwsSaved)
        this.cwsActive = false
        SimVar.SetSimVarValue('K:AUTOPILOT_ON', SimVarValueType.Number, 0)
        SimVar.SetSimVarValue(ExtApVars.cws, SimVarValueType.Bool, 0)
    }

    /** Writes the library's modes and references as L:vars (only when they change) for both G5s. */
    private publishState(ap: ExtGarminAutopilot): void {
        const v = ap.apValues
        const armedAlt = ap.fmaSnapshot()
        this.setVar('L:AS5_AP_LAT', v.lateralActive.get())
        this.setVar('L:AS5_AP_LAT_ARM', v.lateralArmed.get())
        this.setVar('L:AS5_AP_VERT', v.verticalActive.get())
        this.setVar('L:AS5_AP_VERT_ARM', v.verticalArmed.get())
        this.setVar('L:AS5_AP_APPR_ARM', armedAlt.approachArmed)
        this.setVar('L:AS5_AP_ALT_ARM', armedAlt.altitudeArmed)
        this.setVar('L:AS5_AP_CAP_ARM', armedAlt.captureArmed ? 1 : 0)
        this.setVar('L:AS5_AP_ALT_REF', Math.round(v.capturedAltitude.get()))
        this.setVar('L:AS5_AP_VS_REF', Math.round(v.selectedVerticalSpeed.get()))
        this.setVar('L:AS5_AP_IAS_REF', Math.round(v.selectedIas.get()))
    }

    private setVar(name: string, value: number): void {
        if (this.published.get(name) === value) return
        this.published.set(name, value)
        SimVar.SetSimVarValue(name, SimVarValueType.Number, value)
    }
}
