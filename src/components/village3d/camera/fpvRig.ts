import * as THREE from 'three';

/** First-person viewmodel: hands, village lantern, claws and held prop, parented to the camera. */
export function createFpvRig(camera: THREE.PerspectiveCamera) {
  const fpvRigGroup = new THREE.Group();
  fpvRigGroup.visible = false;
  camera.add(fpvRigGroup);

  const fpvSleeveMat = new THREE.MeshStandardMaterial({ color: 0x3b4958, roughness: 0.85, flatShading: true });
  const fpvSkinMat = new THREE.MeshStandardMaterial({ color: 0xe8b08a, roughness: 0.78, flatShading: true });
  const fpvLanternMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const fpvDarkIronMat = new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.5, metalness: 0.6, flatShading: true });

  const fpvLeftHandGroup = new THREE.Group();
  fpvLeftHandGroup.position.set(-0.27, -0.25, -0.54);
  fpvLeftHandGroup.scale.setScalar(0.68);
  const fpvSleeveGeo = new THREE.CylinderGeometry(0.048, 0.064, 0.34, 8);
  const fpvHandSphereGeo = new THREE.BoxGeometry(0.085, 0.075, 0.095);
  const leftSleeveMesh = new THREE.Mesh(fpvSleeveGeo, fpvSleeveMat);
  leftSleeveMesh.rotation.x = Math.PI / 2.3;
  leftSleeveMesh.rotation.z = -0.22;
  leftSleeveMesh.position.set(-0.04, -0.1, 0.14);
  const leftPalmMesh = new THREE.Mesh(fpvHandSphereGeo, fpvSkinMat);
  const fpvLanternBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.046, 0.14, 7),
    fpvLanternMat
  );
  fpvLanternBody.position.set(0.02, -0.11, -0.02);
  const fpvLanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.058, 7), fpvDarkIronMat);
  fpvLanternCap.position.set(0.02, -0.02, -0.02);
  const fpvLanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.06, 0.025, 7), fpvDarkIronMat);
  fpvLanternBase.position.set(0.02, -0.19, -0.02);
  fpvLeftHandGroup.add(leftSleeveMesh, leftPalmMesh, fpvLanternBody, fpvLanternCap, fpvLanternBase);
  fpvRigGroup.add(fpvLeftHandGroup);

  const fpvRightHandGroup = new THREE.Group();
  fpvRightHandGroup.position.set(0.30, -0.28, -0.48);
  fpvRightHandGroup.scale.setScalar(0.62);
  const rightSleeveMesh = new THREE.Mesh(fpvSleeveGeo, fpvSleeveMat);
  rightSleeveMesh.rotation.x = Math.PI / 2.3;
  rightSleeveMesh.rotation.z = 0.22;
  rightSleeveMesh.position.set(0.04, -0.1, 0.14);
  const rightPalmMesh = new THREE.Mesh(fpvHandSphereGeo, fpvSkinMat);
  fpvRightHandGroup.add(rightSleeveMesh, rightPalmMesh);

  const fpvClawsGroup = new THREE.Group();
  const clawGeo = new THREE.ConeGeometry(0.016, 0.095, 5);
  const clawMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  for (let c = -1; c <= 1; c++) {
    const claw = new THREE.Mesh(clawGeo, clawMat);
    claw.rotation.x = -Math.PI / 2.2;
    claw.position.set(c * 0.026, 0.01, -0.075);
    fpvClawsGroup.add(claw);
  }
  fpvClawsGroup.visible = false;
  fpvRightHandGroup.add(fpvClawsGroup);

  const fpvPropHolderGroup = new THREE.Group();
  fpvPropHolderGroup.position.set(0, 0.06, -0.04);
  const fpvHeldTomato = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.065, 1),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4, flatShading: true })
  );
  const fpvHeldEgg = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.058, 1),
    new THREE.MeshStandardMaterial({ color: 0xfef9c3, roughness: 0.4, flatShading: true })
  );
  fpvHeldEgg.scale.set(0.85, 1.22, 0.85);
  const fpvHeldRose = new THREE.Mesh(
    new THREE.ConeGeometry(0.06, 0.14, 7),
    new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.5, flatShading: true })
  );
  fpvHeldRose.rotation.x = Math.PI;
  const fpvHeldWater = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.048, 0.11, 8),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, flatShading: true })
  );
  fpvPropHolderGroup.add(fpvHeldTomato, fpvHeldEgg, fpvHeldRose, fpvHeldWater);
  fpvRightHandGroup.add(fpvPropHolderGroup);

  // FPV Pointing Index Finger (extends cleanly from right palm when voting in First-Person View)
  const fpvPointFinger = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.02, 0.105),
    fpvSkinMat
  );
  fpvPointFinger.position.set(0, 0.01, -0.075);
  fpvPointFinger.visible = false;
  fpvRightHandGroup.add(fpvPointFinger);

  fpvRigGroup.add(fpvRightHandGroup);

  return {
    fpvRigGroup,
    fpvLeftHandGroup,
    fpvRightHandGroup,
    fpvClawsGroup,
    fpvHeldTomato,
    fpvHeldEgg,
    fpvHeldRose,
    fpvHeldWater,
    fpvPointFinger,
  };
}
