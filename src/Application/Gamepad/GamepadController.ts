import Application from '../Application';
import UIEventBus from '../UI/EventBus';
import {
    BUTTON,
    PadActivity,
    Repeat,
    buttonLabel,
    currentPad,
    lookStick,
    padDirection,
    padKind,
    padShared,
    stick,
    type Direction,
    type PadKind,
} from './pad';
import { pickInDirection } from './spatial';
import './gamepad.css';

// the whole site on a controller. the race's car reads the pad itself
// (Racing/Input/DrivingInput.ts); everything else goes through here: the
// d-pad or left stick moves a focus between the page's buttons, A presses, B
// goes back, like esc. menus get their tabs on the bumpers, the showroom and
// the garage turn the car on the right stick. any mouse, touch or key hands
// the page back

type Context = 'busy' | 'drive' | 'menu' | 'showroom';
type Frame = {
    pad: Gamepad;
    down: boolean[];
    pressed: (button: number) => boolean;
    lx: number;
    ly: number;
    rx: number;
    ry: number;
    dt: number;
    now: number;
};

const FOCUSABLE =
    'button, a[href], input, select, textarea, summary, [tabindex]';
// the overlays, topmost first
const OVERLAYS = [
    '.race-name',
    '.car-picker',
    '.garage',
    '.race-photo',
    '.race-help',
    '.race-menu-overlay',
    '.race-lobby-choice',
];
// where a menu's focus starts
const DEFAULTS = [
    '.race-help-tabs .on',
    '.race-menu-primary',
    '.race-photo-save',
    '.look-hint-primary',
    '.garage-tabs .on',
    '.car-card[aria-pressed="true"]',
    '.race-lobby-options button',
    '.race-lobby-actions button:last-child',
];
const TABS = '.garage-tabs, .pm-tabs, .car-picker-filters, .race-help-tabs';
const TEXT_INPUTS = new Set([
    'text',
    'search',
    'email',
    'url',
    'tel',
    'password',
    'number',
]);
const DRIVE_HINT_MS = 7000;
const SCROLL_SPEED = 900;
// garage turntable, in the drag's pixels a second at full stick
const GARAGE_TURN = 300;
const GARAGE_TILT = 120;
// photo mode zoom, in wheel delta a second on a held trigger
const PHOTO_ZOOM = 500;

const isTextField = (element: Element | null) =>
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && TEXT_INPUTS.has(element.type));

const isScroller = (node: HTMLElement) => {
    if (node.scrollHeight <= node.clientHeight + 1) return false;
    return /(auto|scroll)/.test(getComputedStyle(node).overflowY);
};

// react only sees a value it didn't set through the native setter
const setValue = (
    element: HTMLInputElement | HTMLSelectElement,
    value: string,
) => {
    const proto =
        element instanceof HTMLSelectElement
            ? HTMLSelectElement.prototype
            : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
};

export default class GamepadController {
    application: Application;
    connected = false;
    kind: PadKind = 'xbox';
    prev: boolean[] = [];
    activity = new PadActivity();
    repeat = new Repeat();
    current: HTMLElement | null = null;
    // where the focus was in the showroom and each menu, for coming back to it
    memory = new Map<string, HTMLElement>();
    context: Context = 'busy';
    key = 'busy';
    lastFrame = 0;
    // the driving hints show for a while from here
    since = 0;
    hints: HTMLDivElement;
    hintKey = '';
    revving = false;
    // the photo camera was moving last frame, so letting go sends one stop
    photoMoving = false;

    constructor() {
        this.application = new Application();
        this.hints = document.createElement('div');
        this.hints.className = 'pad-hints';
        this.hints.setAttribute('aria-hidden', 'true');
        document.body.append(this.hints);

        window.addEventListener(
            'gamepadconnected',
            () => (this.connected = true),
        );
        window.addEventListener('gamepaddisconnected', () => {
            this.connected = Boolean(currentPad());
            if (!this.connected) {
                this.activity.update(null);
                this.prev = [];
                this.lastFrame = 0;
                this.setActive(false);
            }
        });
        this.connected = Boolean(currentPad());

        // a real mouse move, touch, wheel or key hands the page back. our own
        // esc presses aren't trusted, so they don't
        const leave = (event: Event) => {
            if (event.isTrusted) this.setActive(false);
        };
        window.addEventListener(
            'mousemove',
            (event) => {
                if (event.movementX || event.movementY) leave(event);
            },
            true,
        );
        window.addEventListener('pointerdown', leave, true);
        window.addEventListener('wheel', leave, {
            capture: true,
            passive: true,
        });
        window.addEventListener('keydown', leave, true);
    }

    update() {
        if (!this.connected) return;
        const pad = currentPad();
        if (!pad) {
            this.activity.update(null);
            this.prev = [];
            this.lastFrame = 0;
            this.setActive(false);
            return;
        }
        if (this.activity.index !== pad.index) this.prev = [];
        const started = this.activity.update(pad);
        const now = performance.now();
        const dt = this.lastFrame
            ? Math.min(0.1, (now - this.lastFrame) / 1000)
            : 0;
        this.lastFrame = now;
        const down = Array.from(pad.buttons, (button) => button.pressed);
        const prev = this.prev;
        this.prev = down;
        // plugged in but not in use, like a set of pedals. finding out what
        // the page shows lays it out, which is too much for every frame
        if (!padShared.active && !started) return;
        const [lx, ly] = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
        const [rx, ry] = lookStick(pad);
        const frame: Frame = {
            pad,
            down,
            pressed: (button) => Boolean(down[button] && !prev[button]),
            lx,
            ly,
            rx,
            ry,
            dt,
            now,
        };

        const context = this.resolveContext();
        const key = this.keyOf(context);
        if (key !== this.key) this.enter(context, key, now);
        // the car leaves the pad alone while a menu has it
        padShared.menuOpen = context === 'menu';

        if (!padShared.active) {
            this.kind = padKind(pad.id);
            this.setActive(true);
            this.since = now;
            // the press that wakes the pad only shows where the focus is,
            // except where the pad acts at once
            if (context !== 'drive') {
                this.repeat.step(padDirection(pad), now);
                this.show(context, now);
                return;
            }
        }
        this.handle(context, frame);
        this.show(context, now);
    }

    // --- what the page is showing ---

    resolveContext(): Context {
        const world = this.application.world;
        if (!world?.car?.model) return 'busy';
        if (document.querySelector('.garage-fade.on, .race-loader')) return 'busy';
        if (this.overlay()) return 'menu';
        return world.raceManager?.active ? 'drive' : 'showroom';
    }

    overlay(): HTMLElement | null {
        for (const selector of OVERLAYS) {
            const element = document.querySelector<HTMLElement>(selector);
            if (element && element.getClientRects().length) return element;
        }
        return null;
    }

    // each menu keeps its own focus
    keyOf(context: Context) {
        if (context !== 'menu') return context;
        return `menu:${this.overlay()?.className.split(' ')[0] ?? ''}`;
    }

    enter(context: Context, key: string, now: number) {
        if (this.context === 'menu') this.setRev(false);
        if (this.current) this.memory.set(this.key, this.current);
        if (context !== this.context) this.since = now;
        this.context = context;
        this.key = key;
        // back where the focus was, if it's still there
        const remembered = this.memory.get(key);
        this.setCurrent(remembered?.isConnected ? remembered : null);
    }

    handle(context: Context, frame: Frame) {
        if (context === 'menu') this.handleMenu(frame);
        else if (context === 'showroom') this.handleShowroom(frame);
        else this.setCurrent(null);
    }

    // --- menus: the lobby card, the garage, the pause menu, the car picker ---

    handleMenu(frame: Frame) {
        const scope = this.overlay();
        if (!scope) return;
        const pause = scope.matches('.race-menu-overlay');
        const photo = scope.matches('.race-photo');
        // photo mode's left stick moves the camera, so only the d-pad moves the focus
        const direction = this.repeat.step(
            padDirection(
                photo
                    ? {
                          index: frame.pad.index,
                          connected: frame.pad.connected,
                          mapping: frame.pad.mapping,
                          buttons: frame.pad.buttons,
                          axes: [],
                      }
                    : frame.pad,
            ),
            frame.now,
        );
        const element = this.current;
        const sideways = direction === 'left' || direction === 'right';
        if (!(
            sideways &&
            element &&
            this.adjust(element, direction === 'right' ? 1 : -1)
        )) {
            this.navigate(() => this.domItems(scope, false), direction, scope);
        }
        if (frame.pressed(BUTTON.A) && this.current)
            this.activate(this.current);
        if (frame.pressed(BUTTON.B)) {
            if (isTextField(document.activeElement))
                (document.activeElement as HTMLElement).blur();
            else if (pause) this.resume();
            else this.pressKey('Escape');
        }
        if (pause && frame.pressed(BUTTON.MENU)) this.resume();
        if (!photo && frame.pressed(BUTTON.LB)) this.switchTab(scope, -1);
        if (!photo && frame.pressed(BUTTON.RB)) this.switchTab(scope, 1);
        if (scope.matches('.garage')) {
            if (frame.rx || frame.ry) {
                UIEventBus.dispatch('race:garageOrbit', {
                    dx: frame.rx * GARAGE_TURN * frame.dt,
                    dy: frame.ry * GARAGE_TILT * frame.dt,
                    stick: true,
                });
            }
            this.setRev(Boolean(frame.down[BUTTON.RT]));
        } else if (scope.matches('.race-photo')) {
            if (frame.rx || frame.ry) {
                UIEventBus.dispatch('race:photoOrbit', {
                    dx: frame.rx * GARAGE_TURN * frame.dt,
                    dy: frame.ry * GARAGE_TILT * frame.dt,
                });
            }
            // the triggers zoom, out on the left one
            const zoom = (frame.down[BUTTON.LT] ? 1 : 0) - (frame.down[BUTTON.RT] ? 1 : 0);
            if (zoom) UIEventBus.dispatch('race:photoZoom', { delta: zoom * PHOTO_ZOOM * frame.dt });
            // the left stick moves it, the bumpers down and up, a stick click faster
            const rise = (frame.down[BUTTON.RB] ? 1 : 0) - (frame.down[BUTTON.LB] ? 1 : 0);
            const moving = Boolean(frame.lx || frame.ly || rise);
            if (moving || this.photoMoving) {
                UIEventBus.dispatch('race:photoMove', {
                    x: frame.lx,
                    y: rise,
                    z: -frame.ly,
                    fast: Boolean(frame.down[BUTTON.L3]),
                });
            }
            this.photoMoving = moving;
        } else if (frame.ry) {
            this.scroll(scope, frame.ry * SCROLL_SPEED * frame.dt);
        }
    }

    resume() {
        UIEventBus.dispatch('race:setPaused', { paused: false });
    }

    setRev(on: boolean) {
        if (on === this.revving) return;
        this.revving = on;
        UIEventBus.dispatch('race:garageRev', { on });
    }

    // the bumpers step through a menu's tabs (garage) or filters (car picker)
    switchTab(scope: HTMLElement, step: number) {
        const row = scope.querySelector(TABS);
        if (!row) return;
        const tabs = Array.from(
            row.querySelectorAll<HTMLButtonElement>('button'),
        ).filter((tab) => !tab.disabled);
        if (!tabs.length) return;
        const at = tabs.findIndex(
            (tab) =>
                tab.classList.contains('on') ||
                tab.classList.contains('active') ||
                tab.getAttribute('aria-pressed') === 'true',
        );
        const next = tabs[(Math.max(0, at) + step + tabs.length) % tabs.length];
        next.click();
        if (this.current && row.contains(this.current)) this.setCurrent(next);
    }

    // left and right move a slider or a dropdown instead of the focus
    adjust(element: HTMLElement, step: 1 | -1) {
        if (element instanceof HTMLInputElement && element.type === 'range') {
            const min = Number(element.min) || 0;
            const max = element.max === '' ? 100 : Number(element.max);
            const unit = Number(element.step) || 1;
            const delta = Math.max(unit, (max - min) / 20);
            const raw = Number(element.value) + delta * step;
            const snapped = min + Math.round((raw - min) / unit) * unit;
            const next = Math.min(max, Math.max(min, snapped));
            setValue(element, String(Number(next.toFixed(6))));
            return true;
        }
        if (element instanceof HTMLSelectElement) {
            const index = Math.min(
                element.options.length - 1,
                Math.max(0, element.selectedIndex + step),
            );
            if (index !== element.selectedIndex)
                setValue(element, element.options[index].value);
            return true;
        }
        return false;
    }

    // --- the showroom ---

    handleShowroom(frame: Frame) {
        this.navigate(
            () => this.domItems(document.body, true),
            this.repeat.step(padDirection(frame.pad), frame.now),
        );
        if (frame.pressed(BUTTON.A)) {
            if (this.current) this.activate(this.current);
            else UIEventBus.dispatch('showroom:drive', {});
        }
        if (frame.pressed(BUTTON.B)) this.back();
        // menu: straight to play, or to the folded panel's button
        if (frame.pressed(BUTTON.MENU)) {
            const first = ['.look-hint-primary', '.look-hint-menu']
                .map((selector) => document.querySelector<HTMLElement>(selector))
                .find((element) => element && this.usable(element, true));
            if (first) this.setCurrent(first);
        }
        if (frame.rx || frame.ry) {
            this.application.camera.orbit(frame.rx * frame.dt, frame.ry * frame.dt);
        }
    }

    back() {
        const active = document.activeElement;
        if (active instanceof HTMLElement && isTextField(active)) active.blur();
        else this.pressKey('Escape');
    }

    // --- the focus ---

    // the item list is only built for a move, or when the focus went away
    navigate(
        items: () => HTMLElement[],
        direction: Direction | null,
        scope?: HTMLElement,
    ) {
        let list: HTMLElement[] | null = null;
        if (!this.current || !this.stillThere(this.current, scope)) {
            list = items();
            this.setCurrent(this.defaultItem(list, scope));
        }
        const current = this.current;
        if (!direction || !current) return;
        list = list || items();
        const index = pickInDirection(
            current.getBoundingClientRect(),
            list.map((element) => element.getBoundingClientRect()),
            direction,
        );
        if (index >= 0) this.setCurrent(list[index]);
        // nothing that way: show what's past the last button (the menu's notes)
        else if (scope && (direction === 'up' || direction === 'down')) {
            this.scroll(scope, direction === 'down' ? 160 : -160);
        }
    }

    stillThere(element: HTMLElement, scope?: HTMLElement) {
        if (!element.isConnected || (scope && !scope.contains(element)))
            return false;
        return this.usable(element, !scope);
    }

    defaultItem(items: HTMLElement[], scope: ParentNode = document) {
        for (const selector of DEFAULTS) {
            const element = scope.querySelector<HTMLElement>(selector);
            if (element && items.includes(element)) return element;
        }
        return items[0] || null;
    }

    setCurrent(element: HTMLElement | null) {
        const old = this.current;
        if (old === element) return;
        if (old) {
            old.removeAttribute('data-pad-focus');
            if (isTextField(old) && document.activeElement === old) old.blur();
        }
        this.current = element;
        if (!element) return;
        element.setAttribute('data-pad-focus', '');
        // a text field takes the focus only on A, or a phone opens its keyboard
        if (!isTextField(element) && document.activeElement !== element) {
            element.focus({ preventScroll: true });
        }
        this.reveal(element);
    }

    activate(element: HTMLElement) {
        if (isTextField(element)) {
            element.focus();
            return;
        }
        if (element instanceof HTMLSelectElement) {
            const next = (element.selectedIndex + 1) % element.options.length;
            setValue(element, element.options[next].value);
            return;
        }
        if (element instanceof HTMLInputElement && element.type === 'range')
            return;
        element.click();
    }

    // the page's buttons, inputs and links that can take a press right now
    domItems(root: ParentNode, onScreen: boolean): HTMLElement[] {
        const items: HTMLElement[] = [];
        root.querySelectorAll<HTMLElement>(FOCUSABLE).forEach((element) => {
            if (this.usable(element, onScreen)) items.push(element);
        });
        return items;
    }

    usable(element: HTMLElement, onScreen: boolean) {
        if (element.tabIndex < 0 || (element as HTMLButtonElement).disabled)
            return false;
        if (
            element instanceof HTMLInputElement &&
            (element.type === 'hidden' || element.type === 'color')
        ) {
            return false;
        }
        // a new tab needs a real click, which a pad press isn't
        if (element instanceof HTMLAnchorElement && element.target === '_blank')
            return false;
        if (element.closest('[aria-hidden="true"]')) return false;
        // inside a closed details, only its summary shows
        const details = element.closest('details');
        if (details && !details.open && !element.closest('summary'))
            return false;
        const rect = element.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return false;
        if (
            onScreen &&
            (rect.right <= 0 ||
                rect.bottom <= 0 ||
                rect.left >= window.innerWidth ||
                rect.top >= window.innerHeight)
        ) {
            return false;
        }
        const check = (
            element as HTMLElement & {
                checkVisibility?: (options: Record<string, boolean>) => boolean;
            }
        ).checkVisibility;
        if (
            check &&
            !check.call(element, {
                checkOpacity: true,
                checkVisibilityCSS: true,
            })
        )
            return false;
        const style = getComputedStyle(element);
        return (
            style.visibility !== 'hidden' &&
            style.pointerEvents !== 'none' &&
            Number(style.opacity) > 0.05
        );
    }

    // keeps the focused control in view inside a scrolling panel
    reveal(element: HTMLElement) {
        for (
            let node = element.parentElement;
            node && node !== document.body;
            node = node.parentElement
        ) {
            if (!isScroller(node)) continue;
            const box = node.getBoundingClientRect();
            const rect = element.getBoundingClientRect();
            const margin = 16;
            if (rect.top < box.top + margin)
                node.scrollTop -= box.top + margin - rect.top;
            else if (rect.bottom > box.bottom - margin)
                node.scrollTop += rect.bottom - (box.bottom - margin);
            return;
        }
    }

    scroll(scope: HTMLElement, amount: number) {
        let scroller: HTMLElement | null = null;
        const start =
            this.current && scope.contains(this.current) ? this.current : null;
        for (
            let node = start;
            node && !scroller;
            node = node === scope ? null : node.parentElement
        ) {
            if (isScroller(node)) scroller = node;
        }
        scroller =
            scroller ||
            (isScroller(scope) ? scope : null) ||
            Array.from(scope.querySelectorAll<HTMLElement>('*')).find(
                isScroller,
            ) ||
            null;
        if (scroller) scroller.scrollTop += amount;
    }

    // esc and the like, through the page's own key handlers
    pressKey(key: string) {
        const init = { key, code: key, bubbles: true, cancelable: true };
        document.body.dispatchEvent(new KeyboardEvent('keydown', init));
        document.body.dispatchEvent(new KeyboardEvent('keyup', init));
    }

    // --- pad mode and the button hints ---

    setActive(active: boolean) {
        if (active === padShared.active) return;
        padShared.active = active;
        document.documentElement.classList.toggle('pad-mode', active);
        if (active) return;
        const element = this.current;
        if (
            element &&
            document.activeElement === element &&
            !isTextField(element)
        )
            element.blur();
        this.setCurrent(null);
        this.setRev(false);
        this.hints.classList.remove('on');
        this.hintKey = '';
    }

    show(context: Context, now: number) {
        this.setHints(this.hintsFor(context, now));
        // menus sit in the middle or on one side: the hints take the other corner
        if (context === 'menu') {
            const scope = this.overlay();
            const panel =
                scope?.querySelector(
                    '.garage-panel, .race-menu-panel, .race-lobby-card',
                ) || scope;
            const rect = panel?.getBoundingClientRect();
            this.hints.classList.toggle(
                'right',
                Boolean(
                    rect &&
                    rect.left + rect.width / 2 < window.innerWidth / 2 - 1,
                ),
            );
        }
    }

    hintsFor(context: Context, now: number): [string, string][] {
        const label = (button: keyof typeof BUTTON) =>
            buttonLabel(this.kind, button);
        const bumpers = `${label('LB')} ${label('RB')}`;
        switch (context) {
            case 'showroom':
                return [
                    [label('A'), 'Select'],
                    ['RS', 'Look around'],
                    [label('MENU'), 'Play'],
                ];
            case 'menu': {
                const scope = this.overlay();
                const list: [string, string][] = [
                    [label('A'), 'Select'],
                    [
                        label('B'),
                        scope?.matches('.race-menu-overlay')
                            ? 'Resume'
                            : 'Back',
                    ],
                ];
                if (scope?.querySelector(TABS)) list.push([bumpers, 'Tabs']);
                if (scope?.matches('.garage'))
                    list.push(['RS', 'Turn'], [label('RT'), 'Rev']);
                if (scope?.matches('.race-photo'))
                    list.push(
                        ['LS', 'Move'],
                        ['RS', 'Orbit'],
                        [bumpers, 'Down, up'],
                        [`${label('LT')} ${label('RT')}`, 'Zoom'],
                    );
                return list;
            }
            case 'drive':
                if (now - this.since > DRIVE_HINT_MS) return [];
                return [
                    [label('RT'), 'Gas'],
                    [label('LT'), 'Brake'],
                    [label('A'), 'Handbrake'],
                    [label('X'), 'Camera'],
                    [label('Y'), 'Reset'],
                    [label('MENU'), 'Pause'],
                ];
            default:
                return [];
        }
    }

    setHints(list: [string, string][]) {
        const key = `${this.context}|${list.map((entry) => entry.join(':')).join('|')}`;
        if (key === this.hintKey) return;
        this.hintKey = key;
        this.hints.classList.toggle('on', list.length > 0);
        this.hints.classList.toggle('corner', this.context === 'menu');
        if (!list.length) return;
        this.hints.replaceChildren(
            ...list.map(([button, action]) => {
                const entry = document.createElement('span');
                const glyph = document.createElement('kbd');
                glyph.textContent = button;
                entry.append(glyph, action);
                return entry;
            }),
        );
    }
}
