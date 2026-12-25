import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tokenize, boneKey, matchHumanBones, matchClips, matchFace, matchVrmExpressions, autoMapping, mergeMapping, describeEmotion } from '../src/shared/naming.js';

const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/model-names.json', import.meta.url), 'utf8'));

test('tokenize splits camelCase, separators and digits', () => {
  assert.deepEqual(tokenize('mixamorig:LeftForeArm'), ['mixamorig', 'left', 'fore', 'arm']);
  assert.deepEqual(tokenize('b_Spine01_02'), ['b', 'spine', '01', '02']);
  assert.deepEqual(tokenize('J_Bip_L_UpperArm'), ['j', 'bip', 'l', 'upper', 'arm']);
  assert.deepEqual(tokenize('upperarm.l'), ['upperarm', 'l']);
});

test('boneKey finds side and drops helpers', () => {
  assert.deepEqual({ ...boneKey('Bip01_L_UpperArm'), tokens: undefined }, { side: 'l', core: 'upperarm', tokens: undefined, helper: false });
  assert.equal(boneKey('lShldrBend').side, 'l');
  assert.equal(boneKey('handIK.l').helper, true);
  assert.equal(boneKey('J_Roll_L_UpperLeg').helper, true);
});

test('Mixamo names form a humanoid', () => {
  const names = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
    'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
    'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'].map((n) => `mixamorig:${n}`);
  const r = matchHumanBones(names);
  assert.equal(r.humanoid, true);
  assert.equal(r.map.leftUpperArm, 'mixamorig:LeftArm');
  assert.equal(r.map.leftLowerArm, 'mixamorig:LeftForeArm');
  assert.equal(r.map.rightUpperLeg, 'mixamorig:RightUpLeg');
  assert.equal(r.map.rightLowerLeg, 'mixamorig:RightLeg');
  assert.equal(r.map.leftShoulder, 'mixamorig:LeftShoulder');
  assert.equal(r.map.spine, 'mixamorig:Spine');
  assert.equal(r.map.chest, 'mixamorig:Spine2');
});

test('KayKit Mage: humanoid without IK helpers', () => {
  const r = matchHumanBones(fx['Mage.glb'].bones);
  assert.equal(r.humanoid, true);
  assert.equal(r.map.leftUpperArm, 'upperarm.l');
  assert.equal(r.map.rightLowerLeg, 'lowerleg.r');
  assert.equal(r.map.leftFoot, 'foot.l');
  assert.equal(r.map.leftHand, 'hand.l');
});

test('RobotExpressive bones', () => {
  const r = matchHumanBones(fx['RobotExpressive.glb'].bones);
  assert.equal(r.humanoid, true);
  assert.equal(r.map.spine, 'Abdomen');
  assert.equal(r.map.chest, 'Torso');
  assert.equal(r.map.rightUpperArm, 'UpperArm.R');
  assert.equal(r.map.leftShoulder, 'Shoulder.L');
});

test('Rocketbox FBX bones', () => {
  const r = matchHumanBones(fx['Female_Adult_01_facial.fbx'].bones);
  assert.equal(r.humanoid, true);
  assert.equal(r.map.hips, 'Bip01_Pelvis');
  assert.equal(r.map.leftUpperArm, 'Bip01_L_UpperArm');
  assert.equal(r.map.leftLowerArm, 'Bip01_L_Forearm');
  assert.equal(r.map.rightUpperLeg, 'Bip01_R_Thigh');
  assert.equal(r.map.rightLowerLeg, 'Bip01_R_Calf');
  assert.equal(r.map.chest, 'Bip01_Spine2');
});

test('a prop without bones is not a humanoid', () => {
  assert.equal(matchHumanBones(fx['Avocado.glb'].bones).humanoid, false);
  assert.equal(matchHumanBones(['Bone', 'Bone.001', 'Lid', 'Wheel_L', 'Wheel_R']).humanoid, false);
});

test('clips: RobotExpressive', () => {
  const c = matchClips(fx['RobotExpressive.glb'].clips);
  assert.equal(c.idle, 'Idle');
  assert.equal(c.walk, 'Walking');
  assert.equal(c.greet, 'Wave');
  assert.equal(c.happy, 'ThumbsUp');
  assert.equal(c.angry1, 'No');
  assert.equal(c.angry2, 'Punch');
  assert.equal(c.nod, 'Yes');
  assert.equal(c.sad, null);
});

test('clips: Mage picks plain names over weapon variants', () => {
  const c = matchClips(fx['Mage.glb'].clips);
  assert.equal(c.idle, 'Idle');
  assert.equal(c.walk, 'Walking_A');
  assert.equal(c.happy, 'Cheer');
  assert.equal(c.angry2, 'Unarmed_Melee_Attack_Punch_A');
  assert.equal(c.angry3, 'Unarmed_Melee_Attack_Kick');
  assert.equal(c.greet, null);
});

test('clips: Fox and unrelated names', () => {
  const c = matchClips(fx['Fox.glb'].clips);
  assert.equal(c.idle, 'Survey');
  assert.equal(c.walk, 'Walk');
  assert.equal(c.happy, null);
  const d = matchClips(['Take 001', 'Armature|ArmatureAction']);
  assert.equal(d.idle, null);
  assert.equal(d.walk, null);
});

test('face: ARKit shapes with a prefix', () => {
  const f = matchFace(fx['Female_Adult_01_facial.fbx'].morphs);
  assert.equal(f.style, 'arkit');
  assert.ok(Object.keys(f.emotions.happy).some((k) => /MouthSmileLeft$/.test(k)));
  assert.ok(Object.keys(f.emotions.angry3).some((k) => /BrowDownRight$/.test(k)));
  assert.ok(Object.keys(f.emotions.surprised).some((k) => /EyeWideLeft$/.test(k)));
  assert.equal(f.blink.length, 2);
  assert.ok(!Object.keys(f.emotions.happy).some((k) => /MouthLeft$/.test(k) && !/Smile/.test(k)));
});

test('face: plain named shapes', () => {
  const f = matchFace(fx['RobotExpressive.glb'].morphs);
  assert.equal(f.style, 'named');
  assert.deepEqual(f.emotions.angry3, { Angry: 1 });
  assert.deepEqual(f.emotions.sad, { Sad: 1 });
  assert.deepEqual(f.emotions.happy, {});
  assert.deepEqual(matchFace([]).style, 'none');
  assert.deepEqual(matchFace(['Key 1', 'Key 2']).style, 'none');
});

test('face: VRoid shapes prefer the whole-face ones', () => {
  const f = matchFace(fx['Sendagaya_Shino.vrm'].morphs);
  assert.ok(/Fcl_ALL_Joy$/.test(Object.keys(f.emotions.happy)[0]));
  assert.ok(/Fcl_ALL_Angry$/.test(Object.keys(f.emotions.angry2)[0]));
  assert.ok(/Fcl_EYE_Close$/.test(f.blink[0]));
});

test('VRM expressions: VRM 0 and VRM 1 names', () => {
  const a = matchVrmExpressions(fx['Sendagaya_Shino.vrm'].vrmExpressions);
  const b = matchVrmExpressions(fx['VRM1_Constraint_Twist_Sample.vrm'].vrmExpressions);
  for (const m of [a, b]) {
    assert.equal(Object.keys(m.emotions.happy).length, 1);
    assert.equal(Object.keys(m.emotions.angry3).length, 1);
    assert.equal(Object.keys(m.emotions.sad).length, 1);
    assert.equal(Object.keys(m.emotions.surprised).length, 1);
    assert.equal(m.blink.length, 1);
  }
  assert.ok(Object.values(b.emotions.angry1)[0] < Object.values(b.emotions.angry3)[0]);
});

test('autoMapping and labels', () => {
  const robot = autoMapping({ clips: fx['RobotExpressive.glb'].clips, morphs: fx['RobotExpressive.glb'].morphs, humanoid: true });
  assert.equal(robot.walk.clip, 'Walking');
  assert.equal(describeEmotion(robot.emotions.angry2, { humanoid: true, motion: 'auto' }).text, 'Native face + Native animation');
  assert.equal(describeEmotion(robot.emotions.sad, { humanoid: true, motion: 'auto' }).text, 'Native face + Built-in motion');
  const avocado = autoMapping({ clips: [], morphs: [], humanoid: false });
  assert.equal(describeEmotion(avocado.emotions.happy, { humanoid: false, motion: 'auto' }).text, 'Simulated with body language and effects');
  const mage = autoMapping({ clips: fx['Mage.glb'].clips, morphs: [], humanoid: true });
  assert.equal(describeEmotion(mage.emotions.happy, { humanoid: true, motion: 'auto' }).text, 'Native animation');
  assert.equal(describeEmotion(mage.emotions.sad, { humanoid: true, motion: 'auto' }).text, 'Built-in motion and effects');
});

test('mergeMapping keeps valid edits and drops stale ones', () => {
  const info = { clips: ['Idle', 'Wave', 'Dance'], morphs: ['Angry', 'Smile'], humanoid: true };
  const auto = autoMapping(info);
  const merged = mergeMapping(auto, {
    fit: { scale: 9, yaw: 90, lift: 'x' },
    walk: { clip: 'Gone' },
    emotions: { happy: { clip: 'Dance', face: { Smile: 0.4, Missing: 1 }, effects: false }, greet: { clip: null } },
    motion: 'language'
  }, info);
  assert.equal(merged.fit.scale, 3);
  assert.equal(merged.fit.yaw, 90);
  assert.equal(merged.fit.lift, 0);
  assert.equal(merged.walk.clip, auto.walk.clip);
  assert.equal(merged.emotions.happy.clip, 'Dance');
  assert.deepEqual(merged.emotions.happy.face, { Smile: 0.4 });
  assert.equal(merged.emotions.happy.effects, false);
  assert.equal(merged.emotions.greet.clip, null);
  assert.equal(merged.motion, 'language');
  assert.deepEqual(mergeMapping(auto, null, info), auto);
});
