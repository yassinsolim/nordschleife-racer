import type { CSSProperties } from 'react';
import type { CubeTexture, Texture } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader';

declare global {
    type Resource =
        | TextureResource
        | CubeTextureResource
        | ModelResource
        | AudioResource
        | JsonResource;

    interface StyleSheetCSS {
        [key: string]: CSSProperties;
    }

    type TextureResource = {
        name: string;
        type: 'texture';
        path: string;
        // set at load, so the texture can go to the gpu before its model exists
        flipY?: boolean;
    };

    type CubeTextureResource = {
        name: string;
        type: 'cubeTexture';
        path: string[];
    };

    type ModelResource = {
        name: string;
        type: 'gltfModel';
        path: string;
    };

    type AudioResource = {
        name: string;
        type: 'audio';
        path: string;
    };

    type JsonResource = {
        name: string;
        type: 'json';
        path: string;
    };

    type LoadedResource =
        | LoadedTexture
        | LoadedCubeTexture
        | LoadedModel
        | LoadedAudio
        | LoadedJson;

    type LoadedTexture = Texture;

    type LoadedModel = GLTF;

    type LoadedCubeTexture = CubeTexture;

    type LoadedAudio = AudioBuffer;

    type LoadedJson = Record<string, any>;

    // path under static/ -> content hash, and -> size in bytes, set by the
    // production build
    const __ASSET_VERSIONS__: Record<string, string>;
    const __ASSET_SIZES__: Record<string, number>;
}
