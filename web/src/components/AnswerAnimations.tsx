import type { ComponentType } from 'react';
import type { AnswerAnimationId } from '../types';
import { AcImpedanceTriangleAnimation } from './animations/AcImpedanceTriangleAnimation';
import { AmpacityDeratingAnimation } from './animations/AmpacityDeratingAnimation';
import { AutoSwitchAnimation } from './animations/AutoSwitchAnimation';
import { ClampMeterAnimation } from './animations/ClampMeterAnimation';
import { DelaySwitchAnimation } from './animations/DelaySwitchAnimation';
import { DoublePoleSwitchAnimation } from './animations/DoublePoleSwitchAnimation';
import { EarthTesterEpcAnimation } from './animations/EarthTesterEpcAnimation';
import { ElcbTripAnimation } from './animations/ElcbTripAnimation';
import { FourWaySwitchAnimation } from './animations/FourWaySwitchAnimation';
import { FukusenzuSteps3DAnimation } from './animations/FukusenzuSteps3DAnimation';
import { FukusenzuStepsAnimation } from './animations/FukusenzuStepsAnimation';
import { GroundingDClassAnimation } from './animations/GroundingDClassAnimation';
import { HotaruSwitchAnimation } from './animations/HotaruSwitchAnimation';
import { KakuninSwitchAnimation } from './animations/KakuninSwitchAnimation';
import { LockOutletAnimation } from './animations/LockOutletAnimation';
import { MeggerTestAnimation } from './animations/MeggerTestAnimation';
import { MetalConduitEddyAnimation } from './animations/MetalConduitEddyAnimation';
import { MotorReverseAnimation } from './animations/MotorReverseAnimation';
import { NonojiBendAnimation } from './animations/NonojiBendAnimation';
import { OutletPolarityAnimation } from './animations/OutletPolarityAnimation';
import { ParallelResistanceAnimation } from './animations/ParallelResistanceAnimation';
import { PilotLampModesAnimation } from './animations/PilotLampModesAnimation';
import { RingSleeveCrimpAnimation } from './animations/RingSleeveCrimpAnimation';
import { RingSleeveMatrixAnimation } from './animations/RingSleeveMatrixAnimation';
import { SinglePhase2vs3Animation } from './animations/SinglePhase2vs3Animation';
import { SinglePhase3WireBreakAnimation } from './animations/SinglePhase3WireBreakAnimation';
import { ThreeWaySwitchAnimation } from './animations/ThreeWaySwitchAnimation';
import { WireResistanceDimAnimation } from './animations/WireResistanceDimAnimation';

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
  'fukusenzu-steps-3d': FukusenzuSteps3DAnimation,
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
