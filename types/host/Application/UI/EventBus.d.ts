declare const UIEventBus: {
    on<T>(event: string, listener: (payload: T) => void): void;
    dispatch(event: string, payload?: unknown): void;
};

export default UIEventBus;
