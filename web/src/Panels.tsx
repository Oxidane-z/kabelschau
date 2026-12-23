// The inspector is in inspector/ and the dock in dock/. This file only hands them on, so that what imports them
// from here goes on working. New code imports from there.
export { Inspector } from './inspector/Inspector'
export { Dock as Bottom } from './dock/Dock'
export { num } from './inspector/common'
