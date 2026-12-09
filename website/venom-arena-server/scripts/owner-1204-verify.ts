// ============================================================================
// OWNER 2026-12-04 VERIFICATION (server side)
// ============================================================================
// Run: cd venom-arena-server && bun scripts/owner-1204-verify.ts
//
// Verifies, against the REAL server modules:
//   R1  Map radius: every arena config (easy/medium/hard) is 6000px
//       (owner round 3: "make the map size to 6000 rim").
//   R1b Speed constants unchanged: 75 px/s normal / 150 px/s boost.
//   R1c Smooth-turn constants present with the friend-spec values.
//   R2  Clumsy-tier constants (owner round 3: "bots still do not die easily"
//       + "barely keep personal space — 100px → 25px, body awareness halved
//       (60px → 20px)"): BOT_CLUMSY_FRACTION = 0.75, CLUMSY_PS_RANGE = 25,
//       CLUMSY_BODY_RANGE = 20, emergency head-sight line
//       `data.clumsy ? 5 : 130` — verified by direct module value +
//       source-text checks of the reflex implementation.
//   R3  Mistake-drift constants: 0.45-1.3 rad, ~0.9-1.6s hold, every 2.3-5s.
//   R4  ONLINE_ARENA_CONFIG source uses spawnRadius 6000 (game-server).
//   R5  Snake type carries the smooth-turn state fields (turnRamp/coilHold).
//
// Exit code 1 on any failure.
// ============================================================================

import { getArenaConfig, BASE_SPEED, BOOST_SPEED, TURN_RAMP_TIME, TURN_RAMP_START, TURN_RAMP_DROP, COIL_TIGHTEN_TIME, COIL_TIGHTEN_MAX, COIL_RELEASE_TIME, TURN_RAMP_DEADZONE_RAD, COIL_HOLD_DEADZONE_RAD } from '../src/lib/snake/config';
import { BOT_CLUMSY_FRACTION } from '../src/lib/snake/bot-ai';
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { pass++; console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

console.log('── R1: arena map radius 8000 → 6000 ──');
for (const id of ['practice-easy', 'practice-medium', 'practice-hard']) {
  const ac = getArenaConfig(id);
  check(`${id}.spawnRadius === 6000`, ac.spawnRadius === 6000, `got ${ac.spawnRadius}`);
  check(`${id}.initialSpawnRadius === 6000`, ac.initialSpawnRadius === 6000, `got ${ac.initialSpawnRadius}`);
  check(`${id}.mapHalf === 6000`, ac.mapHalf === 6000, `got ${ac.mapHalf}`);
  check(`${id}.mapRadiusSq === 36000000`, ac.mapRadiusSq === 6000 * 6000, `got ${ac.mapRadiusSq}`);
}

console.log('── R1b: speed constants (Neon Serpents retune 2026-12-10) ──');
check('BASE_SPEED = 2.4 px/tick (144 px/s)', BASE_SPEED === 2.4, `${BASE_SPEED * 60} px/s`);
check('BOOST_SPEED = 5.52 px/tick (331 px/s)', BOOST_SPEED === 5.52, `${BOOST_SPEED * 60} px/s`);

console.log('── R1c: smooth-turn model constants (friend spec) ──');
check('TURN_RAMP_TIME = 0.3s', TURN_RAMP_TIME === 0.3, `${TURN_RAMP_TIME}`);
check('TURN_RAMP_START = 0.35', TURN_RAMP_START === 0.35, `${TURN_RAMP_START}`);
check('TURN_RAMP_DROP = 0.12s', TURN_RAMP_DROP === 0.12, `${TURN_RAMP_DROP}`);
check('COIL_TIGHTEN_TIME = 1.2s', COIL_TIGHTEN_TIME === 1.2, `${COIL_TIGHTEN_TIME}`);
check('COIL_TIGHTEN_MAX = 0.45', COIL_TIGHTEN_MAX === 0.45, `${COIL_TIGHTEN_MAX}`);
check('COIL_RELEASE_TIME = 0.5s', COIL_RELEASE_TIME === 0.5, `${COIL_RELEASE_TIME}`);
check('TURN_RAMP_DEADZONE_RAD = 0.05', TURN_RAMP_DEADZONE_RAD === 0.05, `${TURN_RAMP_DEADZONE_RAD}`);
check('COIL_HOLD_DEADZONE_RAD = 0.6', COIL_HOLD_DEADZONE_RAD === 0.6, `${COIL_HOLD_DEADZONE_RAD}`);

console.log('── R2: clumsy tier round 3 — 75% share, PS 25px, body 20px ──');
check('BOT_CLUMSY_FRACTION = 0.75', BOT_CLUMSY_FRACTION === 0.75, `${BOT_CLUMSY_FRACTION}`);
const botAiSrc = readFileSync(new URL('../src/lib/snake/bot-ai.ts', import.meta.url), 'utf8');
check('emergency head sight line is `data.clumsy ? 5 : 130`', /const repelR = data\.clumsy \? 5 : 130;/.test(botAiSrc));
check('clumsy PS range constant CLUMSY_PS_RANGE = 25', /const CLUMSY_PS_RANGE = 25;/.test(botAiSrc));
check('clumsy body range constant CLUMSY_BODY_RANGE = 20', /const CLUMSY_BODY_RANGE = 20;/.test(botAiSrc));
check('runCollisionAvoidance uses per-tier psRange', /const psRange = data\.clumsy \? CLUMSY_PS_RANGE : PS_RANGE;/.test(botAiSrc));
check('clumsy body-awareness uses CLUMSY_BODY_RANGE', /const bodyRange = data\.clumsy \? CLUMSY_BODY_RANGE : BODY_AVOID_RANGE;/.test(botAiSrc));
check('clumsy body probe scan ~40px', /Math\.max\(40, snake\.speed \* 10\)/.test(botAiSrc));
check('clumsy escape lerp 0.4 vs skilled 0.75', /lerpAngle\(curAngle, bestA, data\.clumsy \? 0\.4 : 0\.75\)/.test(botAiSrc));
check('clumsy lateral guard 30px vs skilled 90px', /const LAT = data\.clumsy \? 30 : 90;/.test(botAiSrc));
check('clumsy coil-threat break 30px heads', /const coilHeadR = data\.clumsy \? 30 : 90;/.test(botAiSrc));
check('clumsy coil-threat break 15px bodies', /const coilBodyR = data\.clumsy \? 15 : 40;/.test(botAiSrc));

console.log('── R3: clumsy mistake-drift constants ──');
check('mistake hold 55..99 ticks (~0.9-1.6s)', /mistakeTicks = 55 \+ Math\.floor\(Math\.random\(\) \* 45\)/.test(botAiSrc));
check('mistake magnitude 0.45..1.3 rad', /mistakeAngle = \(Math\.random\(\) < 0\.5 \? -1 : 1\) \* \(0\.45 \+ Math\.random\(\) \* 0\.85\)/.test(botAiSrc));
check('mistake interval 140..300 ticks (2.3-5s)', /nextMistakeAt = state\.tickCount \+ 140 \+ Math\.floor\(Math\.random\(\) \* 160\)/.test(botAiSrc));

console.log('── R4: online arena uses 6000 ──');
const gsSrc = readFileSync(new URL('../src/game-server/index.ts', import.meta.url), 'utf8');
check('ONLINE_ARENA_CONFIG spawnRadius = 6000', /const spawnRadius = 6000;/.test(gsSrc));
check('server moveSnake runs the smooth-turn model', /snake\.turnRamp = ramp;/.test(gsSrc) && /snake\.coilHold = coil;/.test(gsSrc) && /rampedMaxTurn/.test(gsSrc));
check('no hardcoded 8000 spawnRadius left in game-server', !/spawnRadius = 8000/.test(gsSrc));

console.log('── R5: Snake carries smooth-turn state ──');
const typesSrc = readFileSync(new URL('../src/lib/snake/types.ts', import.meta.url), 'utf8');
check('types.ts declares turnRamp?: number', /turnRamp\?: number;/.test(typesSrc));
check('types.ts declares coilHold?: number', /coilHold\?: number;/.test(typesSrc));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
