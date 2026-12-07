import {
    FmaMasterSlot,
    FmaMasterSlotState,
    FmaModeSlot,
    FmaModeSlotActiveData,
} from '@microsoft/msfs-garminsdk'
import { ComponentProps, FSComponent, Subscribable, VNode } from '@microsoft/msfs-sdk'

import { ReactiveComponent } from '../common/Reactive'

/** State of the extended master slot: off, AP engaged, CW (control wheel steering). */
export type ExtMasterState = 'off' | 'on' | 'cw' | 'disc-manual' | 'disc-auto'

export interface APInfoBarSubjects {
    apState: Subscribable<FmaMasterSlotState>
    ydState: Subscribable<FmaMasterSlotState>
    lateralActive: Subscribable<FmaModeSlotActiveData>
    lateralArmed: Subscribable<string>
    verticalActive: Subscribable<FmaModeSlotActiveData>
    verticalArmedPrimary: Subscribable<string>
    verticalArmedSecondary: Subscribable<string>
    verticalReference: Subscribable<string>
    hasAnnunciation: Subscribable<boolean>
    // Added by Michael Livingston
    // Purpose: Extended master slot (AP / CW) for aircraft with a GFC 500 style autopilot.
    // Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.1.7 (CWS)
    // Notes: Opt-in per aircraft; default behaviour unchanged.
    extActive: Subscribable<boolean>
    extMasterLabel: Subscribable<string>
    extMasterState: Subscribable<ExtMasterState>
    extTrimPrompt: Subscribable<string>
}

export interface APInfoBarProps extends APInfoBarSubjects, ComponentProps {}

export class APInfoBarComponent extends ReactiveComponent<APInfoBarProps> {
    render(): VNode {
        const {
            apState,
            ydState,
            lateralActive,
            lateralArmed,
            verticalActive,
            verticalArmedPrimary,
            verticalArmedSecondary,
            verticalReference,
            extActive,
            extMasterLabel,
            extMasterState,
        } = this.props

        return (
            <div class="ap-infobar" ext={extActive.map(on => (on ? '1' : '0'))}>
                <div class="ap-infobar-section ap-infobar-lateral">
                    <span class="ap-infobar-armed">{lateralArmed}</span>
                    <FmaModeSlot active={lateralActive} />
                </div>

                <div class="ap-infobar-section ap-infobar-status">
                    <FmaMasterSlot class="ap-master-default" state={apState}>
                        AP
                    </FmaMasterSlot>
                    <span class="ap-ext-master" state={extMasterState}>
                        {extMasterLabel}
                    </span>
                    <FmaMasterSlot state={ydState}>YD</FmaMasterSlot>
                </div>

                <div class="ap-infobar-section ap-infobar-vertical">
                    <div class="ap-infobar-group">
                        <FmaModeSlot active={verticalActive} />
                        <span class="ap-infobar-reference">{verticalReference}</span>
                    </div>
                    <div class="ap-infobar-group">
                        <span class="ap-infobar-armed">{verticalArmedPrimary}</span>
                    </div>
                    <div class="ap-infobar-group">
                        <span class="ap-infobar-armed">{verticalArmedSecondary}</span>
                    </div>
                </div>
            </div>
        )
    }
}
