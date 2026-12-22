import * as THREE from 'three';

/**
 * Clones a prepared car model without its wheel rig. The rig points at live
 * scene objects, and `Object3D.clone` copies `userData` through JSON, which
 * would serialise every mesh and geometry the rig refers to.
 */
export const cloneCarModel = (model: THREE.Group): THREE.Group => {
    const { raceWheelRig } = model.userData;
    if (!raceWheelRig) return model.clone(true);

    delete model.userData.raceWheelRig;
    try {
        return model.clone(true);
    } finally {
        model.userData.raceWheelRig = raceWheelRig;
    }
};
