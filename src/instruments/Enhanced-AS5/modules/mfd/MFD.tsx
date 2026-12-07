import {
    ComponentProps,
    EventBus,
    FSComponent,
    MappedSubject,
    Subject,
    Subscribable,
    VNode,
} from '@microsoft/msfs-sdk'

import { AvionicsInteractionManager } from '../common/AvionicsInteractionManager'
import { AvionicsPage, KnobValueUnit, PageId } from '../common/AvionicsPage'
import { DropdownOverlay } from '../common/DropdownOverlay'
import { G5Settings } from '../common/G5Settings'
import { GPSSIndicator } from '../common/GPSSIndicator'
import { Menu } from '../common/Menu'
import { BEARING_POINTERS, BearingPointerValue, NavSource, NavSourceLabel } from '../common/Nav'
import { ReactiveComponent } from '../common/Reactive'
import { SubmenuOverlay } from '../common/SubmenuOverlay'
import { Colors, TOGGLE_MODES, ToggleMode } from '../common/Utils'
import { ValueSelectOverlay } from '../common/ValueSelectOverlay'
import { VerticalDeviationIndicatorComponent } from '../common/VerticalDeviationIndicator'
import { BearingPointerDataProvider } from '../providers/BearingPointerDataProvider'
import { AltimeterSubjects, CDISubjects, CourseGuidance } from '../providers/NavSourceDataProvider'
import { G5CustomEvents } from '../publishers/G5CustomPublisher'
import { G5NavEvents } from '../publishers/G5NavPublisher'
import { HSIComponent } from './HSIndicator'
import { LeftInfoPanel } from './LeftInfoPanel'
import { RightInfoPanel } from './RightInfoPanel'
import { WindIndicator } from './WindIndicator'

const IMAGES = '/Pages/VCockpit/Instruments/NavSystems/AS5/Images'

type MfdOverlay = 'heading' | 'course' | 'obs' | 'setup' | 'bp-1' | 'bp-2' | 'wind'

interface WaypointDistanceInfoProps extends ComponentProps {
    bus: EventBus
    navSource: Subscribable<NavSource>
}

class WaypointDistanceInfo extends ReactiveComponent<WaypointDistanceInfoProps> {
    private readonly nav = this.props.bus.getSubscriber<G5NavEvents>()

    private readonly gpsActiveWaypoint = this.consume(this.nav.on('gps_active_waypoint'), false)
    private readonly gpsDistance = this.consume(this.nav.on('gps_wp_distance'), 0)
    private readonly nav1HasDme = this.consume(this.nav.on('nav1_has_dme'), false)
    private readonly nav1Dme = this.consume(this.nav.on('nav1_dme'), 0)
    private readonly nav2HasDme = this.consume(this.nav.on('nav2_has_dme'), false)
    private readonly nav2Dme = this.consume(this.nav.on('nav2_dme'), 0)

    // Added by Michael Livingston
    // Purpose: Hide the waypoint distance box when a VOR/LOC source (Nav1/Nav2) is selected on an opted-in aircraft.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.2.2 (HSI data fields)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    private readonly extAp = this.consume(
        this.props.bus.getSubscriber<G5CustomEvents>().on('ext_ap'),
        false
    )

    private readonly hidden = this.track(
        MappedSubject.create(
            ([ext, source]) => (ext && source !== NavSource.GPS ? 'true' : 'false'),
            this.extAp,
            this.props.navSource
        )
    )

    private readonly mode = this.track(
        this.props.navSource.map(source => (source === NavSource.GPS ? NavSource.GPS : 'VOR'))
    )

    private readonly distanceText = this.track(
        MappedSubject.create(
            ([source, gpsActive, gpsDistance, nav1HasDme, nav1Dme, nav2HasDme, nav2Dme]) => {
                switch (source) {
                    case NavSource.Nav1:
                        return nav1HasDme ? fastToFixed(nav1Dme, 1) : '---'
                    case NavSource.Nav2:
                        return nav2HasDme ? fastToFixed(nav2Dme, 1) : '---'
                    default:
                        return gpsActive ? fastToFixed(gpsDistance, 1) : '---'
                }
            },
            this.props.navSource,
            this.gpsActiveWaypoint,
            this.gpsDistance,
            this.nav1HasDme,
            this.nav1Dme,
            this.nav2HasDme,
            this.nav2Dme
        )
    )

    render(): VNode {
        return (
            <div id="WaypointDistance" hide-vloc={this.hidden}>
                <div>DIST NM</div>
                <div id="WaypointDistanceValue" mode={this.mode}>
                    {this.distanceText}
                </div>
            </div>
        )
    }
}

export interface MfdContentProps extends ComponentProps {
    bus: EventBus
    manager: AvionicsInteractionManager
    settings: G5Settings
    switchPage: (id: PageId) => void
    altimeter: AltimeterSubjects
    navSource: Subscribable<NavSource>
    navSourceLabel: Subscribable<NavSourceLabel>
    selectedCourse: Subscribable<number>
    currentNavCourse: Subscribable<CourseGuidance>
    cdi: CDISubjects
}

export class MfdContent extends ReactiveComponent<MfdContentProps> implements AvionicsPage {
    private readonly menu = FSComponent.createRef<Menu>()
    private readonly setupSubmenu = FSComponent.createRef<SubmenuOverlay>()
    private readonly bp1Selector = FSComponent.createRef<DropdownOverlay<BearingPointerValue>>()
    private readonly bp2Selector = FSComponent.createRef<DropdownOverlay<BearingPointerValue>>()
    private readonly windSelector = FSComponent.createRef<DropdownOverlay<ToggleMode>>()
    private readonly hsi = Subject.create<HSIComponent | null>(null)

    private readonly activeOverlay = Subject.create<MfdOverlay | null>(null)

    readonly knobUnit = Subject.create(KnobValueUnit.Degrees)

    private readonly bearingPointer1 = this.props.settings.getSetting('g5BearingPointer1')
    private readonly bearingPointer2 = this.props.settings.getSetting('g5BearingPointer2')
    private readonly windMode = this.props.settings.getSetting('g5WindMode')

    readonly knobValue = this.track(
        MappedSubject.create(
            ([overlay, heading, course]) => (overlay === 'course' ? course : heading),
            this.activeOverlay,
            this.props.manager.selectedHeading,
            this.props.manager.selectedCourse
        )
    )

    private readonly headingActive = this.track(
        this.activeOverlay.map(overlay => overlay === 'heading')
    )
    private readonly courseActive = this.track(
        this.activeOverlay.map(overlay => overlay === 'course')
    )
    private readonly setupActive = this.track(
        this.activeOverlay.map(overlay => overlay === 'setup')
    )
    private readonly obsOverlayActive = this.track(
        this.activeOverlay.map(overlay => overlay === 'obs')
    )
    private readonly bearingPointerSelector1Active = this.track(
        this.activeOverlay.map(overlay => overlay === 'bp-1')
    )
    private readonly bearingPointerSelector2Active = this.track(
        this.activeOverlay.map(overlay => overlay === 'bp-2')
    )
    private readonly windSelectorActive = this.track(
        this.activeOverlay.map(overlay => overlay === 'wind')
    )

    private readonly obsActive = this.consume(
        this.props.bus.getSubscriber<G5NavEvents>().on('gps_obs_active'),
        false
    )

    private readonly bearingPointerProvider: BearingPointerDataProvider

    constructor(props: MfdContentProps) {
        super(props)

        this.bearingPointerProvider = new BearingPointerDataProvider(
            this.props.bus,
            this.bearingPointer1,
            this.bearingPointer2
        )
    }

    onAfterRender(): void {
        super.onAfterRender()
        this.bearingPointerProvider.resume()
    }

    destroy(): void {
        this.bearingPointerProvider.destroy()
        super.destroy()
    }

    private readonly setHsi = (instance: HSIComponent | null): void => this.hsi.set(instance)
    private readonly closeMenu = (): void => this.menu.instance.close()
    private readonly openHeading = (): void => this.openOverlay('heading')
    private readonly openCourse = (): void => this.openOverlay('course')
    private readonly openOBS = (): void => this.openOverlay('obs')
    private readonly openPfd = (): void => this.props.switchPage('PFD')
    private readonly openSetup = (): void => this.openOverlay('setup')
    private readonly openBP1 = (): void => this.openOverlay('bp-1')
    private readonly openBP2 = (): void => this.openOverlay('bp-2')
    private readonly openWind = (): void => this.openOverlay('wind')
    private readonly closeOverlays = (): void => this.closeModals()
    private readonly onBearing1Selected = (source?: BearingPointerValue) => {
        if (source !== undefined && source !== null) {
            this.bearingPointer1.set(source)
        }
        this.closeModals()
    }
    private readonly onBearing2Selected = (source?: BearingPointerValue) => {
        if (source !== undefined && source !== null) {
            this.bearingPointer2.set(source)
        }
        this.closeModals()
    }
    private readonly onWindSelected = (mode?: ToggleMode) => {
        if (mode !== undefined && mode !== null) {
            this.windMode.set(mode)
        }
        this.closeModals()
    }

    private readonly toggleGpss = (): void => this.props.manager.toggleGpss()

    get isModalOpen(): boolean {
        return (
            this.activeOverlay.get() !== null || (this.menu.getOrDefault()?.isOpen.get() ?? false)
        )
    }

    closeModals(): void {
        this.menu.instance.close()
        this.activeOverlay.set(null)
    }

    onEvent(event: string): void {
        this.hsi.get()?.onEvent(event)

        if (this.activeOverlay.get() !== null) {
            switch (this.activeOverlay.get()) {
                case 'heading':
                case 'course':
                case 'obs':
                    this.onOverlayEvent(event)
                    break
                case 'setup':
                    this.setupSubmenu.instance.onEvent(event)
                    break
                case 'bp-1':
                    this.bp1Selector.instance.onEvent(event)
                    break
                case 'bp-2':
                    this.bp2Selector.instance.onEvent(event)
                    break
                case 'wind':
                    this.windSelector.instance.onEvent(event)
                    break
            }
        } else if (this.menu.instance.isOpen.get()) {
            this.menu.instance.onEvent(event)
        } else {
            this.onIdleEvent(event)
        }
    }

    private onIdleEvent(event: string): void {
        const { manager } = this.props
        switch (event) {
            case 'Knob_Inc':
                manager.incrementHeading()
                break
            case 'Knob_Dec':
                manager.decrementHeading()
                break
            case 'Knob_Long_Push':
                manager.syncHeading()
                break
            case 'Knob_Push':
            case 'MENU_Push':
                this.menu.instance.open()
                break
        }
    }

    private onOverlayEvent(event: string): void {
        const { manager } = this.props
        const heading = this.activeOverlay.get() === 'heading'
        const course = this.activeOverlay.get() === 'course'
        const obs = this.activeOverlay.get() === 'obs'
        switch (event) {
            case 'Knob_Inc':
                if (heading) manager.incrementHeading()
                else if (course) manager.incrementCourse()
                else if (obs) manager.incrementOBS()
                break
            case 'Knob_Dec':
                if (heading) manager.decrementHeading()
                else if (course) manager.decrementCourse()
                else if (obs) manager.decrementOBS()
                break
            case 'Knob_Long_Push':
                if (heading) manager.syncHeading()
                break
            case 'Knob_Push':
                this.activeOverlay.set(null)
                break
        }
    }

    private openOverlay(overlay: MfdOverlay): void {
        this.menu.instance.close()
        this.activeOverlay.set(overlay)
    }

    render(): VNode {
        const {
            bus,
            manager,
            altimeter,
            navSource,
            navSourceLabel,
            selectedCourse,
            cdi,
            currentNavCourse,
        } = this.props

        return (
            <>
                <div id="HSICompass">
                    <HSIComponent
                        bus={bus}
                        activeSource={navSource}
                        navSourceLabel={navSourceLabel}
                        currentNavCourse={currentNavCourse}
                        bearing1State={this.bearingPointerProvider.bearing1}
                        bearing2State={this.bearingPointerProvider.bearing2}
                        cdiVisible={cdi.cdiVisible}
                        cdiDeviation={cdi.cdiDeviation}
                        noCenterText={false}
                        noBackground={false}
                        noAffectSimRadioNav={false}
                        onApi={this.setHsi}
                        gpssEnabled={manager.gpssEnabled}
                    />
                </div>
                <div id="Infos">
                    <div id="TopLeftBoxes">
                        <GPSSIndicator gpssEnabled={manager.gpssEnabled} />
                        <WindIndicator bus={bus} mode={this.windMode} />
                    </div>
                    <LeftInfoPanel
                        bus={bus}
                        navSource={navSource}
                        course={selectedCourse}
                        bearing1State={this.bearingPointerProvider.bearing1}
                    />
                    <RightInfoPanel
                        bus={bus}
                        bearing2State={this.bearingPointerProvider.bearing2}
                    />
                    <WaypointDistanceInfo bus={bus} navSource={navSource} />
                </div>
                <div id="VerticalDeviation">
                    <VerticalDeviationIndicatorComponent
                        mode={altimeter.verticalDeviationMode}
                        deviation={altimeter.verticalDeviationValue}
                    />
                </div>

                <Menu ref={this.menu} onLongPush={this.closeOverlays}>
                    <Menu.Item
                        title="Back"
                        icon={`${IMAGES}/BACK_ARROW.png`}
                        onSelect={this.closeMenu}
                    />
                    <Menu.Item
                        title="Heading"
                        value={manager.headingText}
                        onSelect={this.openHeading}
                    />
                    <Menu.Item
                        title="Course"
                        value={manager.courseText}
                        onSelect={this.openCourse}
                        hidden={navSource.map(source => source === NavSource.GPS)}
                        color={Colors.GREEN}
                    />
                    <Menu.Item
                        title="GPSS"
                        value={this.props.manager.gpssEnabled}
                        onSelect={this.toggleGpss}
                        hidden={navSource.map(source => source !== NavSource.GPS)}
                        isBoolean
                    />
                    <Menu.Item
                        title="OBS"
                        value={manager.obsText}
                        onSelect={this.openOBS}
                        hidden={this.obsActive.map(active => !active)}
                        color={Colors.MAGENTA}
                    />
                    <Menu.Item title="PFD" icon={`${IMAGES}/PFD.png`} onSelect={this.openPfd} />
                    <Menu.Item
                        title="Setup"
                        icon={`${IMAGES}/SETUP.png`}
                        onSelect={this.openSetup}
                    />
                </Menu>

                <ValueSelectOverlay
                    title="Select Heading"
                    value={manager.headingText}
                    active={this.headingActive}
                />
                <ValueSelectOverlay
                    title="Select Course"
                    value={manager.courseText}
                    active={this.courseActive}
                />
                <ValueSelectOverlay
                    title="OBS Course"
                    value={manager.obsText}
                    active={this.obsOverlayActive}
                />

                <SubmenuOverlay
                    title="Setup"
                    active={this.setupActive}
                    ref={this.setupSubmenu}
                    onLongPush={this.closeOverlays}
                >
                    <SubmenuOverlay.item
                        title="Bearing Pointer 1"
                        onSelect={this.openBP1}
                        value={this.bearingPointer1}
                    />
                    <SubmenuOverlay.item
                        title="Bearing Pointer 2"
                        onSelect={this.openBP2}
                        value={this.bearingPointer2}
                    />
                    <SubmenuOverlay.item
                        title="Wind"
                        onSelect={this.openWind}
                        value={this.windMode}
                    />
                </SubmenuOverlay>

                <DropdownOverlay
                    ref={this.bp1Selector}
                    title="Bearing Pointer 1"
                    selected={this.bearingPointer1}
                    options={BEARING_POINTERS}
                    active={this.bearingPointerSelector1Active}
                    onSelected={this.onBearing1Selected}
                    onLongPush={this.closeOverlays}
                />

                <DropdownOverlay
                    ref={this.bp2Selector}
                    title="Bearing Pointer 2"
                    selected={this.bearingPointer2}
                    options={BEARING_POINTERS}
                    active={this.bearingPointerSelector2Active}
                    onSelected={this.onBearing2Selected}
                    onLongPush={this.closeOverlays}
                />

                <DropdownOverlay
                    ref={this.windSelector}
                    title="Wind"
                    selected={this.windMode}
                    options={TOGGLE_MODES}
                    active={this.windSelectorActive}
                    onSelected={this.onWindSelected}
                    onLongPush={this.closeOverlays}
                />
            </>
        )
    }
}
