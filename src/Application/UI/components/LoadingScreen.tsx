import React, { useCallback, useEffect, useState } from 'react';
import eventBus from '../EventBus';
import Application from '../../Application';
import { isWebGLAvailable } from '../../Utils/webgl';
import { currentStage, type LoadStage } from '../../Utils/loadStages';

type ResourceProgress = {
    sourceName: string;
    progress: number;
};

const FADE_MS = 500;

const LoadingScreen = () => {
    const [webgl] = useState(isWebGLAvailable);
    const [progress, setProgress] = useState(0);
    const [drawn, setDrawn] = useState(currentStage('homepage')?.stage === 'ready');
    const [loadError, setLoadError] = useState<string | null>(null);
    const [phase, setPhase] = useState<'loading' | 'fading' | 'gone'>('loading');

    const start = useCallback(() => {
        setPhase('fading');
        eventBus.dispatch('loadingScreenDone', {});
        // the overlay lets clicks through to the canvas, its children don't
        const ui = document.getElementById('ui');
        if (ui) ui.style.pointerEvents = 'none';
    }, []);

    useEffect(() => {
        const onLoaded = (data: ResourceProgress) => setProgress(data.progress);
        const onFailed = (data: ResourceProgress) => setLoadError(data.sourceName);
        const onStage = (stage: LoadStage) => {
            if (stage.scope === 'homepage' && stage.stage === 'ready') setDrawn(true);
        };
        eventBus.on('loadedSource', onLoaded);
        eventBus.on('failedSource', onFailed);
        eventBus.on('load:stage', onStage);
        return () => {
            eventBus.remove('loadedSource', onLoaded);
            eventBus.remove('failedSource', onFailed);
            eventBus.remove('load:stage', onStage);
        };
    }, []);

    // not before the showroom has been drawn (World.warmUp) and a returning
    // visitor's car wears its saved look
    useEffect(() => {
        if (!webgl || !drawn || loadError || phase !== 'loading') return undefined;
        let live = true;
        void Promise.resolve(new Application().world.carDressing).finally(() => {
            if (live) start();
        });
        return () => {
            live = false;
        };
    }, [webgl, drawn, loadError, phase, start]);

    useEffect(() => {
        if (phase !== 'fading') return undefined;
        const timer = window.setTimeout(() => setPhase('gone'), FADE_MS);
        return () => window.clearTimeout(timer);
    }, [phase]);

    if (phase === 'gone') return null;
    return (
        <div className={`race-loader ${phase === 'fading' ? 'done' : ''}`} data-prevent-click>
            <h1>Nordschleife Racer</h1>
            {!webgl && (
                <p role="alert">
                    This game needs WebGL. Turn it on in your browser&apos;s settings, or open the
                    page in a browser that has it.
                </p>
            )}
            {webgl && loadError && (
                <>
                    <p role="alert">Couldn&apos;t load {loadError}. Check your connection.</p>
                    <button type="button" onClick={() => window.location.reload()}>
                        Reload
                    </button>
                </>
            )}
            {webgl && !loadError && (
                <>
                    <div
                        className="race-loader-bar"
                        role="progressbar"
                        aria-label="Loading"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(progress * 100)}
                    >
                        <span style={{ transform: `scaleX(${progress})` }} />
                    </div>
                    <p>{progress < 1 ? 'Loading the car' : 'Getting the showroom ready'}</p>
                </>
            )}
        </div>
    );
};

export default LoadingScreen;
