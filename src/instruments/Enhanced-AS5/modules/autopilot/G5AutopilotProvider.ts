import { FmaData, FmaMasterSlotState, GarminAPUtils } from '@microsoft/msfs-garminsdk'
import {
    APAltitudeModes,
    APLateralModes,
    APVerticalModes,
    Consumer,
    ConsumerSubject,
    DebounceTimer,
    EventBus,
    MappedSubject,
    MappedSubscribable,
    Subject,
    Subscribable,
} from '@microsoft/msfs-sdk'

import { resolveNavRadioIndex } from '../common/Nav'
import { ReactiveProvider } from '../common/Reactive'
import { APInfoBarSubjects, ExtMasterState } from '../pfd/APInfoBar'
import {
    displayedVerticalArmedLabels,
    FmaModeSlotSource,
    lateralLabel,
    verticalActiveLabel,
    verticalArmedLabels,
} from '../providers/FmaAnnunciations'
import { G5CustomEvents } from '../publishers/G5CustomPublisher'
import { G5NavEvents } from '../publishers/G5NavPublisher'

const formatMach = (mach: number): string =>
    'M ' + (mach < 1 ? fastToFixed(mach, 3).slice(1) : fastToFixed(mach, 3))

const formatKnots = (knots: number): string => fastToFixed(knots, 0)

const formatFeet = (feet: number): string => fastToFixed(feet, 0)

const formatVerticalSpeed = (fpm: number): string => fastToFixed(fpm, 0)

/** Mirrors the disconnect flash of `FmaMasterSlot`, whose duration the SDK does not export. */
const ANNUNCIATION_LINGER_MS = 5000

/** Modes that fly towards an altitude, which is when a Garmin arms the selected-altitude capture. */
const ALTITUDE_CAPTURE_ARMING_MODES: readonly APVerticalModes[] = [
    APVerticalModes.PITCH,
    APVerticalModes.VS,
    APVerticalModes.FLC,
]

const masterSlotState = (engaged: boolean): FmaMasterSlotState =>
    engaged ? FmaMasterSlotState.On : FmaMasterSlotState.Off

interface LateralModes {
    active: APLateralModes
    armed: APLateralModes
}

export class G5AutopilotProvider extends ReactiveProvider {
    private readonly inputs: Subscribable<unknown>[] = []

    private readonly lateralSlot = new FmaModeSlotSource()
    private readonly verticalSlot = new FmaModeSlotSource()

    private readonly lateralArmed = Subject.create('')
    private readonly verticalArmedPrimary = Subject.create('')
    private readonly verticalArmedSecondary = Subject.create('')
    private readonly verticalReference = Subject.create('')

    private readonly apState: MappedSubscribable<FmaMasterSlotState>
    private readonly ydState: MappedSubscribable<FmaMasterSlotState>

    private readonly hasAnnunciation = Subject.create(false)
    private readonly annunciationTimer = new DebounceTimer()

    private readonly gpsDrivesNav1: ConsumerSubject<boolean>
    private readonly navSelected: ConsumerSubject<number>
    private readonly nav1HasLoc: ConsumerSubject<boolean>
    private readonly nav2HasLoc: ConsumerSubject<boolean>

    private readonly wingLeveler: ConsumerSubject<boolean>
    private readonly bankHold: ConsumerSubject<boolean>
    private readonly headingHold: ConsumerSubject<boolean>
    private readonly navHold: ConsumerSubject<boolean>
    private readonly backcourseHold: ConsumerSubject<boolean>
    private readonly approachHold: ConsumerSubject<boolean>

    private readonly pitchHold: ConsumerSubject<boolean>
    private readonly flcActive: ConsumerSubject<boolean>
    private readonly machHold: ConsumerSubject<boolean>
    private readonly altitudeHold: ConsumerSubject<boolean>
    private readonly altitudeArm: ConsumerSubject<boolean>
    private readonly verticalSpeedHold: ConsumerSubject<boolean>
    private readonly glideslopeActive: ConsumerSubject<boolean>
    private readonly glideslopeArm: ConsumerSubject<boolean>

    private readonly airspeedInMach: ConsumerSubject<boolean>
    private readonly managedSpeedInMach: ConsumerSubject<boolean>
    private readonly machSelected: ConsumerSubject<number>
    private readonly iasSelected: ConsumerSubject<number>
    private readonly altitudeSelected: ConsumerSubject<number>
    private readonly extAp: ConsumerSubject<boolean>
    private readonly altitudeHoldRef: ConsumerSubject<number>
    private readonly extAltsArmed: ConsumerSubject<boolean>
    private readonly extAltsCapture: ConsumerSubject<boolean>
    private readonly extIas: ConsumerSubject<boolean>
    private readonly extIasRef: ConsumerSubject<number>
    private readonly extLvl: ConsumerSubject<boolean>
    private readonly extCws: ConsumerSubject<boolean>
    private readonly extTrimPromptValue: ConsumerSubject<number>
    private readonly extDisc: ConsumerSubject<number>
    // Added by Michael Livingston
    // Purpose: State of the library autopilot (run by G5 Index=1), mirrored through L:vars so both G5s show the same FMA.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2 (AFCS modes and annunciations)
    // Notes: Opt-in per aircraft (&ap=1); default behaviour unchanged.
    private readonly libOn: ConsumerSubject<boolean>
    private readonly libLat: ConsumerSubject<number>
    private readonly libLatArmed: ConsumerSubject<number>
    private readonly libVert: ConsumerSubject<number>
    private readonly libVertArmed: ConsumerSubject<number>
    private readonly libApprArmed: ConsumerSubject<number>
    private readonly libAltArmed: ConsumerSubject<number>
    private readonly libCapArmed: ConsumerSubject<boolean>
    private readonly libAltRef: ConsumerSubject<number>
    private readonly libVsRef: ConsumerSubject<number>
    private readonly libIasRef: ConsumerSubject<number>
    private readonly extTrimPrompt = Subject.create('')

    // Added by Michael Livingston
    // Purpose: Master slot of a GFC 500 style autopilot: AP (green), CW (white) during control wheel steering.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.1.7 (CWS)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    private readonly extMasterLabel = Subject.create('')
    private readonly extMasterState = Subject.create<ExtMasterState>('off')
    private readonly extActive = Subject.create(false)
    private readonly verticalSpeedSelected: ConsumerSubject<number>

    get subjects(): APInfoBarSubjects {
        return {
            apState: this.apState,
            ydState: this.ydState,
            lateralActive: this.lateralSlot.subject,
            lateralArmed: this.lateralArmed,
            verticalActive: this.verticalSlot.subject,
            verticalArmedPrimary: this.verticalArmedPrimary,
            verticalArmedSecondary: this.verticalArmedSecondary,
            verticalReference: this.verticalReference,
            hasAnnunciation: this.hasAnnunciation,
            extActive: this.extActive,
            extMasterLabel: this.extMasterLabel,
            extMasterState: this.extMasterState,
            extTrimPrompt: this.extTrimPrompt,
        }
    }

    constructor(bus: EventBus) {
        super()

        const sub = bus.getSubscriber<G5CustomEvents & G5NavEvents>()

        this.gpsDrivesNav1 = this.watch(sub.on('gps_drives_nav1'), false)
        this.navSelected = this.watch(sub.on('nav_selected'), 0)
        this.nav1HasLoc = this.watch(sub.on('nav1_has_loc'), false)
        this.nav2HasLoc = this.watch(sub.on('nav2_has_loc'), false)

        this.wingLeveler = this.watch(sub.on('ap_wing_leveler'), false)
        this.bankHold = this.watch(sub.on('ap_bank_hold'), false)
        this.headingHold = this.watch(sub.on('ap_heading_hold'), false)
        this.navHold = this.watch(sub.on('ap_nav_hold'), false)
        this.backcourseHold = this.watch(sub.on('ap_backcourse_hold'), false)
        this.approachHold = this.watch(sub.on('ap_appr_hold'), false)

        this.pitchHold = this.watch(sub.on('ap_pitch_hold'), false)
        this.flcActive = this.watch(sub.on('ap_flc_active'), false)
        this.machHold = this.watch(sub.on('ap_mach_hold'), false)
        this.altitudeHold = this.watch(sub.on('ap_altitude_hold'), false)
        this.altitudeArm = this.watch(sub.on('ap_altitude_arm'), false)
        this.verticalSpeedHold = this.watch(sub.on('ap_vs_hold'), false)
        this.glideslopeActive = this.watch(sub.on('ap_glideslope_active'), false)
        this.glideslopeArm = this.watch(sub.on('ap_glideslope_arm'), false)

        this.airspeedInMach = this.watch(sub.on('ap_airspeed_in_mach'), false)
        this.managedSpeedInMach = this.watch(sub.on('ap_managed_speed_in_mach'), false)
        this.machSelected = this.watch(sub.on('ap_mach_selected'), 0)
        this.iasSelected = this.watch(sub.on('ap_ias_selected'), 0)
        this.altitudeSelected = this.watch(sub.on('ap_altitude_selected'), 0)
        this.extAp = this.watch(sub.on('ext_ap'), false)
        this.altitudeHoldRef = this.watch(sub.on('ap_altitude_hold_ref'), 0)
        this.extAltsArmed = this.watch(sub.on('ext_alts_armed'), false)
        this.extAltsCapture = this.watch(sub.on('ext_alts_capture'), false)
        this.extIas = this.watch(sub.on('ext_ias'), false)
        this.extIasRef = this.watch(sub.on('ext_ias_ref'), 0)
        this.extLvl = this.watch(sub.on('ext_lvl'), false)
        this.extCws = this.watch(sub.on('ext_cws'), false)
        this.extTrimPromptValue = this.watch(sub.on('ext_trim_prompt'), 0)
        this.extDisc = this.watch(sub.on('ext_disc'), 0)
        this.libOn = this.watch(sub.on('ext_ap_lib'), false)
        this.libLat = this.watch(sub.on('ap_lib_lat'), 0)
        this.libLatArmed = this.watch(sub.on('ap_lib_lat_armed'), 0)
        this.libVert = this.watch(sub.on('ap_lib_vert'), 0)
        this.libVertArmed = this.watch(sub.on('ap_lib_vert_armed'), 0)
        this.libApprArmed = this.watch(sub.on('ap_lib_appr_armed'), 0)
        this.libAltArmed = this.watch(sub.on('ap_lib_alt_armed'), 0)
        this.libCapArmed = this.watch(sub.on('ap_lib_cap_armed'), false)
        this.libAltRef = this.watch(sub.on('ap_lib_alt_ref'), 0)
        this.libVsRef = this.watch(sub.on('ap_lib_vs_ref'), 0)
        this.libIasRef = this.watch(sub.on('ap_lib_ias_ref'), 0)
        this.verticalSpeedSelected = this.watch(sub.on('ap_vs_selected'), 0)

        this.apState = this.track(this.consume(sub.on('ap_master'), false).map(masterSlotState))
        this.ydState = this.track(this.consume(sub.on('ap_yaw_damper'), false).map(masterSlotState))

        const annunciating = this.track(
            MappedSubject.create(
                ([
                    ap,
                    yd,
                    lateral,
                    lateralArmed,
                    vertical,
                    armedPrimary,
                    armedSecondary,
                    extState,
                ]) =>
                    ap === FmaMasterSlotState.On ||
                    extState !== 'off' ||
                    yd === FmaMasterSlotState.On ||
                    lateral.active !== '' ||
                    lateralArmed !== '' ||
                    vertical.active !== '' ||
                    armedPrimary !== '' ||
                    armedSecondary !== '',
                this.apState,
                this.ydState,
                this.lateralSlot.subject,
                this.lateralArmed,
                this.verticalSlot.subject,
                this.verticalArmedPrimary,
                this.verticalArmedSecondary,
                this.extMasterState
            )
        )

        this.live(annunciating.sub(active => this.onAnnunciationChanged(active)))

        for (const input of this.inputs) {
            this.live(input.sub(() => this.annunciate(this.resolve())))
        }
    }

    destroy(): void {
        this.annunciationTimer.clear()
        super.destroy()
    }

    private onAnnunciationChanged(active: boolean): void {
        this.annunciationTimer.clear()

        if (active) {
            this.hasAnnunciation.set(true)
        } else {
            this.annunciationTimer.schedule(
                () => this.hasAnnunciation.set(false),
                ANNUNCIATION_LINGER_MS
            )
        }
    }

    private watch<T>(consumer: Consumer<T>, initial: T): ConsumerSubject<T> {
        const input = this.consume(consumer, initial)
        this.inputs.push(input)
        return input
    }

    private resolve(): FmaData {
        if (this.libOn.get()) {
            return {
                ...GarminAPUtils.createEmptyFmaData(),
                lateralActive: this.libLat.get(),
                lateralArmed: this.libLatArmed.get(),
                verticalActive: this.libVert.get(),
                verticalArmed: this.libVertArmed.get(),
                verticalApproachArmed: this.libApprArmed.get(),
                verticalAltitudeArmed: this.libAltArmed.get(),
                altitudeCaptureArmed: this.libCapArmed.get(),
            }
        }
        const lateral = this.resolveLateralModes()
        const verticalActive = this.resolveVerticalActive()
        const verticalAltitudeArmed = this.resolveAltitudeArmed(verticalActive)

        const isCapturing = verticalActive === APVerticalModes.CAP

        return {
            ...GarminAPUtils.createEmptyFmaData(),
            lateralActive: lateral.active,
            lateralArmed: lateral.armed,
            verticalActive,
            verticalArmed: isCapturing ? APVerticalModes.ALT : APVerticalModes.NONE,
            verticalApproachArmed: this.resolveApproachArmed(),
            verticalAltitudeArmed,
            altitudeCaptureArmed: verticalAltitudeArmed !== APAltitudeModes.NONE && !isCapturing,
        }
    }

    /** A coupled mode awaiting course capture is armed behind whatever is steering meanwhile. */
    private resolveLateralModes(): LateralModes {
        const coupled = this.resolveCoupledMode()
        const steering = this.resolveSteeringMode()

        return steering === APLateralModes.NONE
            ? { active: coupled, armed: APLateralModes.NONE }
            : { active: steering, armed: coupled }
    }

    private resolveSteeringMode(): APLateralModes {
        if (this.wingLeveler.get()) return APLateralModes.LEVEL
        if (this.headingHold.get()) return APLateralModes.HEADING
        if (this.bankHold.get()) return APLateralModes.ROLL
        return APLateralModes.NONE
    }

    private resolveCoupledMode(): APLateralModes {
        if (this.backcourseHold.get()) return APLateralModes.BC
        if (this.navHold.get() || this.approachHold.get()) return this.navLateralMode()
        return APLateralModes.NONE
    }

    private navLateralMode(): APLateralModes {
        if (this.gpsDrivesNav1.get()) return APLateralModes.GPSS
        return this.selectedNavHasLoc() ? APLateralModes.LOC : APLateralModes.VOR
    }

    private selectedNavHasLoc(): boolean {
        return resolveNavRadioIndex(this.navSelected.get()) === 2
            ? this.nav2HasLoc.get()
            : this.nav1HasLoc.get()
    }

    private resolveVerticalActive(): APVerticalModes {
        if (this.glideslopeActive.get()) return this.glidepathMode()
        if (this.altitudeHold.get()) {
            // Added by Michael Livingston
            // Purpose: With the aircraft's own capture logic, show ALTS (capturing) only while it is capturing, otherwise ALT.
            // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.2.2 (ALTS)
            // Notes: Opt-in per aircraft; default behaviour unchanged.
            const capturing = this.extAp.get() ? this.extAltsCapture.get() : this.altitudeArm.get()
            return capturing ? APVerticalModes.CAP : APVerticalModes.ALT
        }
        // Added by Michael Livingston
        // Purpose: Our own IAS mode (sim pitch hold with an adjusted pitch reference) shows as IAS; LVL shows as LVL / LVL.
        // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.3.9 (LVL), §3.2.5.3 (IAS)
        // Notes: Opt-in per aircraft; default behaviour unchanged.
        if (this.extAp.get()) {
            // Added by Michael Livingston
            // Purpose: The aircraft flies the altitude capture in VS (rate proportional to altitude to go); show it as the
            //          altitude capture, not as VS.
            // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.2.2 (ALTS)
            // Notes: Opt-in per aircraft; default behaviour unchanged.
            if (this.extAltsCapture.get() && this.verticalSpeedHold.get())
                return APVerticalModes.CAP
            if (this.extLvl.get() && this.verticalSpeedHold.get()) return APVerticalModes.LEVEL
            if (this.extIas.get() && this.pitchHold.get()) return APVerticalModes.FLC
        }
        if (this.flcActive.get() || this.machHold.get()) return APVerticalModes.FLC
        if (this.verticalSpeedHold.get()) return APVerticalModes.VS
        if (this.pitchHold.get()) return APVerticalModes.PITCH
        return APVerticalModes.NONE
    }

    private resolveApproachArmed(): APVerticalModes {
        return this.glideslopeArm.get() ? this.glidepathMode() : APVerticalModes.NONE
    }

    private resolveAltitudeArmed(verticalActive: APVerticalModes): APAltitudeModes {
        if (verticalActive === APVerticalModes.CAP) return APAltitudeModes.ALTS
        // Added by Michael Livingston
        // Purpose: Show ALTS armed only when the aircraft's own code has actually armed a capture, not whenever PIT, VS or IAS is active.
        // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.2.2 (ALTS)
        // Notes: Opt-in per aircraft; default behaviour unchanged.
        if (this.extAp.get()) {
            return this.extAltsArmed.get() && ALTITUDE_CAPTURE_ARMING_MODES.includes(verticalActive)
                ? APAltitudeModes.ALTS
                : APAltitudeModes.NONE
        }
        return ALTITUDE_CAPTURE_ARMING_MODES.includes(verticalActive)
            ? APAltitudeModes.ALTS
            : APAltitudeModes.NONE
    }

    private glidepathMode(): APVerticalModes {
        return this.gpsDrivesNav1.get() ? APVerticalModes.GP : APVerticalModes.GS
    }

    private resolveReference(mode: APVerticalModes): string {
        if (this.libOn.get()) {
            switch (mode) {
                case APVerticalModes.ALT:
                case APVerticalModes.CAP:
                    return formatFeet(this.libAltRef.get())
                case APVerticalModes.VS:
                    return formatVerticalSpeed(this.libVsRef.get())
                case APVerticalModes.FLC:
                    return formatKnots(this.libIasRef.get())
                default:
                    return ''
            }
        }
        switch (mode) {
            case APVerticalModes.ALT:
            case APVerticalModes.CAP:
                // Added by Michael Livingston
                // Purpose: Show the ALT reference from the hold slot (slot 2), not the altitude bug, because the two differ on a GFC 500 style autopilot.
                // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.2.3 (ALT hold)
                // Notes: Opt-in per aircraft; default behaviour unchanged.
                return formatFeet(
                    this.extAp.get() ? this.altitudeHoldRef.get() : this.altitudeSelected.get()
                )
            case APVerticalModes.VS:
                return formatVerticalSpeed(this.verticalSpeedSelected.get())
            case APVerticalModes.FLC:
                // Added by Michael Livingston
                // Purpose: Show the IAS reference of our own IAS mode.
                // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.3 (IAS)
                // Notes: Opt-in per aircraft; default behaviour unchanged.
                if (this.extAp.get() && this.extIas.get()) return formatKnots(this.extIasRef.get())
                return this.referenceInMach()
                    ? formatMach(this.machSelected.get())
                    : formatKnots(this.iasSelected.get())
            default:
                return ''
        }
    }

    private referenceInMach(): boolean {
        return this.airspeedInMach.get() || this.managedSpeedInMach.get() || this.machHold.get()
    }

    private annunciate(data: Readonly<FmaData>): void {
        const lateralArmed = lateralLabel(data.lateralArmed)
        this.lateralSlot.update(lateralLabel(data.lateralActive), [lateralArmed])
        this.lateralArmed.set(lateralArmed)

        const verticalArmed = verticalArmedLabels(data)
        this.verticalSlot.update(
            verticalActiveLabel(data.verticalActive, data.verticalAltitudeArmed),
            verticalArmed
        )

        const displayed = displayedVerticalArmedLabels(verticalArmed)
        this.verticalArmedPrimary.set(displayed[0] ?? '')
        this.verticalArmedSecondary.set(displayed[1] ?? '')
        this.verticalReference.set(this.resolveReference(data.verticalActive))
        this.updateExtMaster()
        this.updateExtTrimPrompt()
    }

    // Added by Michael Livingston
    // Purpose: TRIM UP / TRIM DOWN prompt over the pitch scale.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.3.1 (trim prompt)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    private updateExtTrimPrompt(): void {
        const prompt = this.extAp.get() || this.libOn.get() ? this.extTrimPromptValue.get() : 0
        this.extTrimPrompt.set(prompt === 1 ? 'TRIM UP' : prompt === 2 ? 'TRIM DOWN' : '')
    }

    // Added by Michael Livingston
    // Purpose: Master slot of a GFC 500 style autopilot: AP (green), CW (white) during control wheel steering.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.1.7 (CWS)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    private updateExtMaster(): void {
        const ext = this.extAp.get() || this.libOn.get()
        this.extActive.set(ext)
        if (!ext) return
        const disc = this.extDisc.get()
        if (disc === 2) {
            this.extMasterLabel.set('AP')
            this.extMasterState.set('disc-auto')
        } else if (disc === 1) {
            this.extMasterLabel.set('AP')
            this.extMasterState.set('disc-manual')
        } else if (this.extCws.get()) {
            this.extMasterLabel.set('CW')
            this.extMasterState.set('cw')
        } else if (this.apState.get() === FmaMasterSlotState.On) {
            this.extMasterLabel.set('AP')
            this.extMasterState.set('on')
        } else {
            this.extMasterLabel.set('')
            this.extMasterState.set('off')
        }
    }
}
