import { DefaultUserSettingManager, EventBus, UserSettingSaveManager } from '@microsoft/msfs-sdk'

import { BearingPointerValue } from './Nav'
import { BaroUnit, OATUnit, ToggleMode } from './Utils'

export type G5SettingTypes = {
    g5BaroUnit: BaroUnit
    g5OatUnit: OATUnit
    g5TasMode: ToggleMode
    g5BearingPointer1: BearingPointerValue
    g5BearingPointer2: BearingPointerValue
    g5WindMode: ToggleMode
}

export type G5Settings = DefaultUserSettingManager<G5SettingTypes>

const SAVE_KEY_PREFIX = 'gomez-g5'
const FALLBACK_AIRCRAFT_MODEL = 'default'

// Added by Michael Livingston
// Purpose: Let an aircraft opt in to the US style defaults (inHg baro). True when the gauge URL carries ext=1
//          (htmlgauge line) or the aircraft already sets L:AS5_EXT_AP.
// Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §2.3 (baro setting units)
// Notes: Opt-in per aircraft; default behaviour unchanged. The URL parameter route is untested in the sim.
export function isExtOptIn(): boolean {
    try {
        if (/[?&]ext=1\b/.test(window.location.search)) return true
    } catch {
        /* ignore */
    }
    try {
        return SimVar.GetSimVarValue('L:AS5_EXT_AP', 'bool') === 1
    } catch {
        return false
    }
}

// Added by Michael Livingston
// Purpose: Opt-in switch for running the Garmin library autopilot inside this G5 (only Index=1 uses it).
// Reference: G5 Pilot's Guide 190-02072-00 Rev. N, §3.1 (AFCS overview)
// Notes: Opt-in per aircraft (&ap=1 or L:AS5_AP_REQ=1); default behaviour unchanged. URL route untested in the sim.
export function isApOptIn(): boolean {
    try {
        if (/[?&]ap=1\b/.test(window.location.search)) return true
    } catch {
        /* ignore */
    }
    try {
        return SimVar.GetSimVarValue('L:AS5_AP_REQ', 'bool') === 1
    } catch {
        return false
    }
}

export function createG5Settings(bus: EventBus): G5Settings {
    return new DefaultUserSettingManager<G5SettingTypes>(bus, [
        { name: 'g5BaroUnit', defaultValue: isExtOptIn() ? 'inHg' : 'hPa' },
        { name: 'g5OatUnit', defaultValue: 'None' },
        { name: 'g5TasMode', defaultValue: 'OFF' },
        { name: 'g5BearingPointer1', defaultValue: 'VLOC1' },
        { name: 'g5BearingPointer2', defaultValue: 'NONE' },
        { name: 'g5WindMode', defaultValue: 'OFF' },
    ])
}

export function loadAndAutoSaveG5Settings(settings: G5Settings): UserSettingSaveManager {
    const saveManager = new UserSettingSaveManager(settings.getAllSettings())
    const aircraftModel: string =
        SimVar.GetSimVarValue('A:ATC MODEL', 'string') || FALLBACK_AIRCRAFT_MODEL
    const saveKey = `${SAVE_KEY_PREFIX}.${aircraftModel}`
    saveManager.load(saveKey)
    saveManager.startAutoSave(saveKey)
    return saveManager
}
