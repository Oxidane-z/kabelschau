// The design document and the edits to it are in model/, one file for each part. This file only hands them
// on, so that what imports them from here goes on working. New code imports from model/.
export {
  type Pos, type Terminal, type Style, type Mate, type Exit, type Connector, type TNode, type Segment, type Splice, type LooseEnd, type Wire,
  type Cable, type ShieldEnd, type FinishedCable, type Label, LABEL_KINDS, PIN_ROLES, PIN_DRIVES, PIN_DATA, type PinData, voltsText, readVolts,
  TYPE_HINTS, type PinRow, type BoardPin, type Interface, fitting, type Device, type Binding, mateOf, type PinPlace, formatOf, type Doc, type Sel,
  type Confirmation, type ReviewRecord, type ParentRecord, emptyDoc,
} from './model/types'
export {
  type Finding, type Release, type Issue, type FindingPath, pathText, type Net, type Gauge, type CutRow, type EndRow, type LabelRow, type Report,
  type MissingForQuote, type BomRow,
} from './model/report'
export {
  PANEL_W, ROW, PANEL_HEAD, THROAT, styleOf, turns, exitOf, exitDir, imageBox, pinSpacing, pinRadius, bodySize, bodyOf, pinLocal, pinWorld, throat,
  pinGrid, panelBox, panelPos, footprint, type Curve, segCurve, housings, FOLD_R, foldHeadings, segFold, segPath, freeFold, drawnLength, drawnRatio,
  bezier, pinCount, cavitiesOf, cavityOf, pinKey, cavityNames, pinConnector, pinName, pinsOf, center, shieldEnds, matesOf, matedPins,
} from './model/geometry'
export {
  addConnector, addStyle, patchStyle, removeStyle, addNode, addSegment, joinLooseParts, addSplice, addLooseEnd, addWire, rotate, move, moveBy,
  duplicate, type Align, align, removeMany, patchConnector, patchSplice, patchLoose, patchWire, patchSegment, patchCable, patchAllowance, labelTarget,
  labelsOn, addLabel, patchLabel, removeLabel, labelWireEnds, pruneLoose, remove, setFold, pinData, declarePin,
} from './model/edit'
export {
  type Mapping, STRAIGHT, REVERSED, mappingsFor, wiresBetween, mappingOf, type Moved, type MovedShield, type Rewiring, remapPins, rewire, mapPins,
  pairMates, setPair,
} from './model/rewire'
export { connectedGroups, packComponents, autoLayout } from './model/layout'
export { asFile, normalize } from './model/normalize'
export { WIRE_COLORS, wireCss } from './model/colors'
