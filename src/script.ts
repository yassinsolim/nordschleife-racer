import './style.css';

import Application from './Application/Application';
import { createUI } from './Application/UI/App';
import { isWebGLAvailable } from './Application/Utils/webgl';

// builds and runs itself from its constructor (a singleton). without webgl the
// page only says so
if (isWebGLAvailable()) new Application();
else createUI();
