const listeners = new Map();

export default {
    on(event, listener) {
        listeners.set(event, [...(listeners.get(event) || []), listener]);
    },
    dispatch(event, payload) {
        (listeners.get(event) || []).forEach((listener) => listener(payload));
    },
    clear() {
        listeners.clear();
    },
};
