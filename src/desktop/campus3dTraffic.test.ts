import {test} from 'node:test';
import assert from 'node:assert/strict';
import {campusTrafficClear,campusTrafficMayStep} from './campus3dTraffic.js';
test('stops before another agent and prevents tunnelling across them',()=>{
 assert.equal(campusTrafficClear({x:0,z:0},{x:.5,z:0},[{x:1,z:0}]),false);
 assert.equal(campusTrafficClear({x:0,z:0},{x:2,z:0},[{x:1,z:0}]),false);
});
test('permits clear passing and retreat from an existing overlap',()=>{
 assert.equal(campusTrafficClear({x:0,z:0},{x:2,z:0},[{x:1,z:1}]),true);
 assert.equal(campusTrafficClear({x:0,z:0},{x:-.1,z:0},[{x:.4,z:0}]),true);
 assert.equal(campusTrafficClear({x:0,z:0},{x:.1,z:0},[{x:.4,z:0}]),false);
});
test('agents meeting head-on in a one-person passage wait, then both arrive without endless passing',()=>{
 const dt=1/60,walkers=[{x:0,z:0,goal:6,stuck:0},{x:6,z:0,goal:0,stuck:0}];
 let waited=0,seconds=0;
 while(walkers.some(w=>w.x!==w.goal)&&seconds<20){
  for(const w of walkers){
   if(w.x===w.goal)continue;
   const other=walkers.find(o=>o!==w)!,left=w.goal-w.x,x=w.x+Math.sign(left)*Math.min(Math.abs(left),dt*3.4);
   if(campusTrafficMayStep(w,campusTrafficClear(w,{x,z:0},[other])))w.x=x;else{w.stuck+=dt;waited+=dt;}
  }
  seconds+=dt;
 }
 assert.deepEqual(walkers.map(w=>w.x),[6,0]);
 assert.ok(waited>1,'they must try waiting before passing');
 assert.ok(walkers.every(w=>w.stuck<3),'normal spacing resumes after passing');
});
