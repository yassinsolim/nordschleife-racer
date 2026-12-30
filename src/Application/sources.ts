import { carOptions, getStoredCarId } from './carOptions';
import { isLowPowerDevice } from './Utils/Device';
import { loadLook, needsRaceModel } from './Racing/Garage/garage';

const initialCarId = getStoredCarId();
const preloadIds = new Set(
    carOptions.filter((car) => car.preload).map((car) => car.id)
);
preloadIds.add(initialCarId);
// a returning visitor's look that needs the race's prepared car: the showroom
// car is dressed before it's shown (World.dressAtStart), and a car whose
// wheels it wears loads with it
const initialLook = loadLook(initialCarId);
export const dressRoomCarAtStart = needsRaceModel(initialLook) && !isLowPowerDevice();
if (dressRoomCarAtStart) preloadIds.add(initialLook.wheels);

const carModelSources: Resource[] = carOptions
    .filter((car) => preloadIds.has(car.id))
    .map((car) => ({
        name: car.resourceName,
        type: 'gltfModel' as const,
        path: car.modelPath,
    }));

const sources: Resource[] = [
    {
        name: 'environmentMapTexture',
        type: 'cubeTexture',
        path: [
            'textures/environmentMap/px.webp',
            'textures/environmentMap/nx.webp',
            'textures/environmentMap/py.webp',
            'textures/environmentMap/ny.webp',
            'textures/environmentMap/pz.webp',
            'textures/environmentMap/nz.webp',
        ],
    },
    ...carModelSources,
];

// race mode only: fetched with the race code, never by the showroom's first
// load (World.ensureRaceManager)
export const raceSources: Resource[] = [
    {
        name: 'nordschleifeData',
        type: 'json',
        path: 'models/Tracks/Nordschleife/nordschleife.json',
    },
];

export default sources;
