import {
    AdcEvents,
    ConsumerSubject,
    EventBus,
    InputAcceleration,
    MappedSubscribable,
    SimVarValueType,
    Subscribable,
    UserSetting,
} from '@microsoft/msfs-sdk'

import { G5CustomEvents } from '../publishers/G5CustomPublisher'
import { G5NavEvents } from '../publishers/G5NavPublisher'
import { G5Settings } from './G5Settings'
import { BaroUnit, formatDegrees3, normalizeDegrees360, OATUnit } from './Utils'

const KNOB_RESET_MS = 600
const KNOB_BIG_INCREMENT = 5
const KNOB_ACCEL_DAMPENING_MS = 35
const ALTITUDE_STEP_FEET = 100
const EXT_ALTITUDE_SYNC_STEP_FEET = 10
const MAX_SELECTED_ALTITUDE_FEET = 50000
const MIN_BARO_HPA = 948
const MAX_BARO_HPA = 1084
const HPA_TO_KOHLSMAN = 16

class KnobAccelerationHelper {
    private readonly accel = new InputAcceleration({
        increment: 1,
        bigIncrement: KNOB_BIG_INCREMENT,
        accelDampeningPeriod: KNOB_ACCEL_DAMPENING_MS,
    })
    private lastTime = 0
    private lastSign = 0
    private target = 0
    private readonly resetMs: number

    constructor(resetMs: number) {
        this.resetMs = resetMs
    }

    step(sign: number, currentValue: number): number {
        const now = Date.now()
        if (now - this.lastTime > this.resetMs || sign !== this.lastSign) {
            this.target = currentValue
            this.accel.resume()
        }
        this.lastTime = now
        this.lastSign = sign
        const step = this.accel.doStep()
        this.target = (((this.target + sign * step) % 360) + 360) % 360
        return this.target
    }
}

/** Owns every sim-variable interaction (heading, course, altitude, baro) and the reactive selected values. */
export class AvionicsInteractionManager {
    readonly selectedHeading: Subscribable<number>
    readonly selectedCourse: Subscribable<number>
    readonly selectedAltitude: ConsumerSubject<number>
    readonly baroInHg: ConsumerSubject<number>
    readonly oatCelsius: ConsumerSubject<number>

    readonly headingText: MappedSubscribable<string>
    readonly courseText: MappedSubscribable<string>
    readonly obsText: MappedSubscribable<string>
    readonly altitudeText: MappedSubscribable<string>

    private readonly headingAccel = new KnobAccelerationHelper(KNOB_RESET_MS)
    private readonly courseAccel = new KnobAccelerationHelper(KNOB_RESET_MS)
    private readonly obsAccel = new KnobAccelerationHelper(KNOB_RESET_MS)

    private readonly baroUnitSub: UserSetting<BaroUnit>
    private readonly OATUnitSub: UserSetting<OATUnit>

    readonly gpssEnabled: ConsumerSubject<boolean>
    private readonly extAp: ConsumerSubject<boolean>

    constructor(bus: EventBus, settings: G5Settings) {
        this.baroUnitSub = settings.getSetting('g5BaroUnit')
        this.OATUnitSub = settings.getSetting('g5OatUnit')

        const sub = bus.getSubscriber<G5CustomEvents & G5NavEvents & AdcEvents>()

        const headingSelected = ConsumerSubject.create(sub.on('ap_heading_selected'), 0)
        const nav1Obs = ConsumerSubject.create(sub.on('nav1_obs'), 0)
        const gpsObs = ConsumerSubject.create(sub.on('gps_obs'), 0)
        this.selectedAltitude = ConsumerSubject.create(sub.on('ap_altitude_selected'), 0)
        this.baroInHg = ConsumerSubject.create(sub.on('altimeter_baro_setting_inhg'), 29.92)
        this.gpssEnabled = ConsumerSubject.create(sub.on('gpss_enabled'), false)
        this.extAp = ConsumerSubject.create(sub.on('ext_ap'), false)
        this.oatCelsius = ConsumerSubject.create(sub.on('ambient_temp_c').withPrecision(1), 0)

        this.selectedHeading = headingSelected.map(normalizeDegrees360)
        this.selectedCourse = nav1Obs.map(normalizeDegrees360)

        this.headingText = this.selectedHeading.map(formatDegrees3)
        this.courseText = this.selectedCourse.map(formatDegrees3)
        this.obsText = gpsObs.map(formatDegrees3)
        this.altitudeText = this.selectedAltitude.map(altitude => fastToFixed(altitude, 0) + 'ft')
    }

    get baroUnit(): Subscribable<BaroUnit> {
        return this.baroUnitSub
    }

    get OATUnit(): Subscribable<OATUnit> {
        return this.OATUnitSub
    }

    incrementHeading(): void {
        this.changeHeading(1)
    }

    decrementHeading(): void {
        this.changeHeading(-1)
    }

    syncHeading(): void {
        this.setSimVar('K:HEADING_BUG_SET', Math.round(Simplane.getHeadingMagnetic()))
    }

    incrementCourse(): void {
        this.changeCourse(1)
    }

    decrementCourse(): void {
        this.changeCourse(-1)
    }

    incrementOBS(): void {
        this.changeOBS(1)
    }

    decrementOBS(): void {
        this.changeOBS(-1)
    }

    // Added by Michael Livingston
    // Purpose: With a GFC 500 style autopilot the altitude knob and sync change only the altitude bug (slot 1) and never the altitude hold target; sync rounds to 10 ft.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.1 (normal altitude controls)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    incrementAltitude(): void {
        if (this.extAp.get()) {
            // Added by Michael Livingston
            // Purpose: First click snaps the altitude bug up to the next hundred, then each click adds 100 ft (bug always in hundreds).
            // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.1 (selected altitude in 100 ft steps)
            // Notes: Opt-in per aircraft; default behaviour unchanged.
            this.setSelectedAltitude(
                Math.floor(this.selectedAltitude.get() / ALTITUDE_STEP_FEET + 1e-6) * ALTITUDE_STEP_FEET + ALTITUDE_STEP_FEET,
            )
            return
        }
        this.setSimVar('K:AP_ALT_VAR_INC', ALTITUDE_STEP_FEET)
    }

    decrementAltitude(): void {
        if (this.extAp.get()) {
            // Added by Michael Livingston
            // Purpose: First click snaps the altitude bug down to the previous hundred, then each click subtracts 100 ft.
            // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.5.1 (selected altitude in 100 ft steps)
            // Notes: Opt-in per aircraft; default behaviour unchanged.
            this.setSelectedAltitude(
                Math.ceil(this.selectedAltitude.get() / ALTITUDE_STEP_FEET - 1e-6) * ALTITUDE_STEP_FEET - ALTITUDE_STEP_FEET,
            )
            return
        }
        this.setSimVar('K:AP_ALT_VAR_DEC', ALTITUDE_STEP_FEET)
    }

    syncAltitude(): void {
        if (this.extAp.get()) {
            const rounded =
                Math.round(Simplane.getAltitude() / EXT_ALTITUDE_SYNC_STEP_FEET) *
                EXT_ALTITUDE_SYNC_STEP_FEET
            this.setSelectedAltitude(rounded)
            return
        }
        const rounded = Math.round(Simplane.getAltitude() / ALTITUDE_STEP_FEET) * ALTITUDE_STEP_FEET
        this.setSimVar('K:AP_ALT_VAR_SET_ENGLISH', rounded)
    }

    /** Writes the altitude bug (slot 1) directly, so slot 0 (all slots) and the hold slot stay untouched. */
    private setSelectedAltitude(feet: number): void {
        const clamped = Math.min(MAX_SELECTED_ALTITUDE_FEET, Math.max(0, Math.round(feet)))
        SimVar.SetSimVarValue('AUTOPILOT ALTITUDE LOCK VAR:1', SimVarValueType.Feet, clamped)
    }

    changeBaroUnits(unit: BaroUnit): void {
        this.baroUnitSub.set(unit)
    }

    changeOATUnits(unit: OATUnit): void {
        this.OATUnitSub.set(unit)
    }

    increaseBaro(): void {
        this.changeBaro(1)
    }

    decreaseBaro(): void {
        this.changeBaro(-1)
    }

    toggleGpss(): void {
        const enable = !this.gpssEnabled.get()
        this.setSimVar('L:AS5_GPSS_ENABLED', enable ? 1 : 0)
    }

    private changeHeading(sign: number): void {
        const currentHeading = Math.round(Simplane.getAutoPilotHeadingLockValueDegrees())
        this.setSimVar('K:HEADING_BUG_SET', this.headingAccel.step(sign, currentHeading))
    }

    private changeCourse(sign: number): void {
        const currentObs = Math.round(SimVar.GetSimVarValue('A:NAV OBS:1', SimVarValueType.Degree))
        this.setSimVar('K:VOR1_SET', this.courseAccel.step(sign, currentObs))
    }

    private changeOBS(sign: number): void {
        const currentObs = Math.round(
            SimVar.GetSimVarValue('A:GPS OBS VALUE', SimVarValueType.Degree)
        )
        this.setSimVar('K:GPS_OBS_SET', this.obsAccel.step(sign, currentObs))
    }

    private changeBaro(direction: 1 | -1): void {
        const unit = this.baroUnitSub.get()
        if (unit === 'hPa') {
            this.changeBaroHPA(direction)
        } else {
            this.changeBaroInHg(direction)
        }
    }

    private changeBaroHPA(direction: 1 | -1): void {
        const currentHpa = SimVar.GetSimVarValue('A:KOHLSMAN SETTING MB:1', 'Millibars')
        const nextHpa = Math.round(currentHpa) + direction
        if (nextHpa >= MIN_BARO_HPA && nextHpa <= MAX_BARO_HPA) {
            SimVar.SetSimVarValue(
                'K:KOHLSMAN_SET',
                SimVarValueType.Number,
                nextHpa * HPA_TO_KOHLSMAN
            )
        }
    }

    private changeBaroInHg(direction: 1 | -1): void {
        if (direction === 1) {
            SimVar.SetSimVarValue('K:KOHLSMAN_INC', SimVarValueType.Number, 0)
        } else {
            SimVar.SetSimVarValue('K:KOHLSMAN_DEC', SimVarValueType.Number, 0)
        }
    }

    private setSimVar(name: string, value: number): void {
        SimVar.SetSimVarValue(name, SimVarValueType.Number, value)
    }
}
