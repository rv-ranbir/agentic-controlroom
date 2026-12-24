import {campusSegmentClear,type Point} from './campus3dNavigation.js';
/** Match the planner's square clearance, including the entire movement segment. */
export function campusTrafficClear(from:Point,to:Point,others:Point[],clearance=.65):boolean{
 return others.every(p=>{
  const before=Math.max(Math.abs(from.x-p.x),Math.abs(from.z-p.z));
  const after=Math.max(Math.abs(to.x-p.x),Math.abs(to.z-p.z));
  if(before<=clearance)return after>before;
  const half=clearance-.25;
  return campusSegmentClear(from,to,[{minX:p.x-half,maxX:p.x+half,minZ:p.z-half,maxZ:p.z+half}]);
 });
}

/** Seconds a walker may spend blocked before it squeezes past whoever is in the way. */
export const CAMPUS_TRAFFIC_PATIENCE=3;
/**
 * Decide whether a walker may take its next step. Two agents meeting in a one-person
 * passage can never route around each other, so blocked time accumulates (sidesteps do
 * not reset it) and, once patience runs out, the walker passes until it is clear again.
 * ponytail: brief visual overlap; back one agent out of the passage if that matters.
 */
export function campusTrafficMayStep(motion:{stuck:number},clear:boolean):boolean{
 const passing=motion.stuck>=CAMPUS_TRAFFIC_PATIENCE;
 if(clear&&passing)motion.stuck=0;
 return clear||passing;
}
