import type { ComponentType } from 'react';
import type { AnswerAnimationId } from '../types';
import {
  AutoSwitchAnimation,
  DelaySwitchAnimation,
  DoublePoleSwitchAnimation,
  FourWaySwitchAnimation,
  HotaruSwitchAnimation,
  KakuninSwitchAnimation,
  LockOutletAnimation,
  ThreeWaySwitchAnimation,
} from './animations/SwitchOutletAnimations';
import {
  AcImpedanceTriangleAnimation,
  AmpacityDeratingAnimation,
  ClampMeterAnimation,
  EarthTesterEpcAnimation,
  ElcbTripAnimation,
  GroundingDClassAnimation,
  MeggerTestAnimation,
  MetalConduitEddyAnimation,
  MotorReverseAnimation,
  ParallelResistanceAnimation,
  SinglePhase2vs3Animation,
  SinglePhase3WireBreakAnimation,
  WireResistanceDimAnimation,
} from './animations/ToolsLawCalcAnimations';
import {
  FukusenzuStepsAnimation,
  NonojiBendAnimation,
  OutletPolarityAnimation,
  PilotLampModesAnimation,
  RingSleeveCrimpAnimation,
  RingSleeveMatrixAnimation,
} from './animations/WiringSleeveAnimations';

type AnimationComponent = ComponentType<{ cardId?: string }>;

const ANIMATION_REGISTRY: Record<AnswerAnimationId, AnimationComponent> = {
  'hotaru-switch': HotaruSwitchAnimation,
  'kakunin-switch': KakuninSwitchAnimation,
  'three-way-switch': ThreeWaySwitchAnimation,
  'four-way-switch': FourWaySwitchAnimation,
  'delay-switch': DelaySwitchAnimation,
  'double-pole-switch': DoublePoleSwitchAnimation,
  'lock-outlet': LockOutletAnimation,
  'auto-switch': AutoSwitchAnimation,
  'ring-sleeve-crimp': RingSleeveCrimpAnimation,
  'ring-sleeve-matrix': RingSleeveMatrixAnimation,
  'fukusenzu-steps': FukusenzuStepsAnimation,
  'outlet-polarity': OutletPolarityAnimation,
  'pilot-lamp-modes': PilotLampModesAnimation,
  'nonoji-bend': NonojiBendAnimation,
  'clamp-meter': ClampMeterAnimation,
  'megger-test': MeggerTestAnimation,
  'earth-tester-epc': EarthTesterEpcAnimation,
  'motor-reverse': MotorReverseAnimation,
  'metal-conduit-eddy': MetalConduitEddyAnimation,
  'grounding-d-class': GroundingDClassAnimation,
  'elcb-trip': ElcbTripAnimation,
  'ampacity-derating': AmpacityDeratingAnimation,
  'parallel-resistance': ParallelResistanceAnimation,
  'wire-resistance-dim': WireResistanceDimAnimation,
  'single-phase-2vs3': SinglePhase2vs3Animation,
  'single-phase-3wire-break': SinglePhase3WireBreakAnimation,
  'ac-impedance-triangle': AcImpedanceTriangleAnimation,
};

export const REGISTERED_ANIMATION_IDS = Object.keys(
  ANIMATION_REGISTRY,
) as AnswerAnimationId[];

export function AnswerAnimationCanvas({
  id,
  cardId,
}: {
  id: AnswerAnimationId;
  cardId?: string;
}) {
  const Comp = ANIMATION_REGISTRY[id];
  if (!Comp) return null;
  return <Comp cardId={cardId} />;
}
