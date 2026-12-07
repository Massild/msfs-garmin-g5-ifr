import { EventBus, LNavEvents, SimVarValueType } from '@microsoft/msfs-sdk'

import { ReactiveProvider } from '../common/Reactive'
import { G5CustomEvents } from '../publishers/G5CustomPublisher'

const NULL_LNAV_COURSE: number | null = null
const FD_BANK_ESTABLISHED_THRESHOLD = 3

export class GpsSteerSynchronizer extends ReactiveProvider {
    private readonly gpssEnabled = this.consume(
        this.bus.getSubscriber<G5CustomEvents>().on('gpss_enabled'),
        false
    )

    // Added by Michael Livingston
    // Purpose: Do not rewrite the heading bug from LNAV (GPSS) when the aircraft opts in, so the pilot's heading bug stays where it was set.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.1 (heading mode)
    // Notes: Opt-in per aircraft (L:AS5_EXT_AP); default behaviour unchanged.
    private readonly extAp = this.consume(
        this.bus.getSubscriber<G5CustomEvents>().on('ext_ap'),
        false
    )

    private readonly fdBank = this.consume(
        this.bus.getSubscriber<G5CustomEvents>().on('flight_director_bank'),
        0
    )

    private readonly lnavTracking = this.consume(
        this.bus.getSubscriber<LNavEvents>().on('lnav_is_tracking'),
        false
    )

    private readonly lnavCourseToSteer = this.consume(
        this.bus.getSubscriber<LNavEvents>().on('lnav_course_to_steer'),
        NULL_LNAV_COURSE
    )

    constructor(private readonly bus: EventBus) {
        super()
    }

    onUpdate(): void {
        if (this.extAp.get()) {
            return
        }

        if (!this.gpssEnabled.get()) {
            return
        }

        if (!this.lnavTracking.get()) {
            return
        }

        if (Math.abs(this.fdBank.get()) >= FD_BANK_ESTABLISHED_THRESHOLD) {
            return
        }

        const courseToSteer = this.lnavCourseToSteer.get()
        if (courseToSteer === null) {
            return
        }

        const magvar = SimVar.GetSimVarValue('MAGVAR', SimVarValueType.Degree)
        let magneticHeading = Math.round(courseToSteer - magvar)
        while (magneticHeading < 0) magneticHeading += 360
        magneticHeading = magneticHeading % 360

        SimVar.SetSimVarValue(
            'AUTOPILOT HEADING LOCK DIR:1',
            SimVarValueType.Degree,
            magneticHeading
        )
    }
}
