import React from 'react';
import ModelCredits from './ModelCredits';

// on the showroom panel and in the pause menu, folded like the model list so the
// panel stays short; licenses come from modelCredits.ts, not from this text
const ShellCredits = () => (
    <div className="shell-credits">
        <details className="race-menu-credits model-credits">
            <summary>Credits</summary>
            <p>
                Car meshes are third-party models under their own licenses.
                The GT63 S was shared by friends of Yassin, and the other cars
                are Sketchfab models. The app shell and the sky the cars reflect started from{' '}
                <a
                    href="https://github.com/henryjeff/portfolio-website"
                    rel="noreferrer noopener"
                    target="_blank"
                >
                    Henry Heffernan&apos;s portfolio
                </a>{' '}
                (MIT).
            </p>
        </details>
        <ModelCredits />
    </div>
);

export default ShellCredits;
